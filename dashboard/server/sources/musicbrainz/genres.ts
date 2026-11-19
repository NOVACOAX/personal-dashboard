import { sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { artistGenre } from '../../db/schema'
import { defineJob } from '../../jobs/runner'
import { queryRows } from '../../lib/sql'

// MusicBrainz asks clients to name themselves and to make at most one request a second.
// Only artist names and Spotify artist ids are sent; nothing about the user.
const API = 'https://musicbrainz.org/ws/2'
const HEADERS = { 'User-Agent': 'PersonalDashboard/1.0 (self-hosted personal dashboard)', 'Accept': 'application/json' }
const PACE_MS = 1_100
const TIMEOUT_MS = 15_000
const RETRY_MISSING_MS = 30 * 86_400_000
const REFRESH_MS = 180 * 86_400_000
const TOP_GENRES = 3
// MusicBrainz answers "busy" (503) to a good share of requests even at one a second, so a busy reply is
// waited out a few times (2, 4, 8, 16 s, or its Retry-After) before the run stops for this hour.
const BUSY_WAITS_MS = [2_000, 4_000, 8_000, 16_000]
const MAX_RETRY_AFTER_MS = 30_000

class SlowDown extends Error {}

/** The server's outbound connections drop now and then (seen with Open Library), so a failed connection is tried 3 times. */
async function fetchRetry(url: string, fetchFn: typeof fetch): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetchFn(url, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) })
    } catch (err) {
      if (attempt >= 3) throw err
      await new Promise(r => setTimeout(r, 500 * attempt))
    }
  }
}

type Sleep = (ms: number) => Promise<void>

async function get<T>(path: string, fetchFn: typeof fetch, sleep: Sleep): Promise<T | null> {
  let res = await fetchRetry(`${API}${path}`, fetchFn)
  for (const wait of BUSY_WAITS_MS) {
    if (res.status !== 503 && res.status !== 429) break
    const after = Number(res.headers.get('retry-after')) * 1000
    await sleep(after > 0 ? Math.min(after, MAX_RETRY_AFTER_MS) : wait)
    res = await fetchRetry(`${API}${path}`, fetchFn)
  }
  if (res.status === 503 || res.status === 429) throw new SlowDown()
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`MusicBrainz: HTTP ${res.status}`)
  return res.json() as Promise<T>
}

const norm = (s: string) => s.trim().toLowerCase()

type Candidate = { key: string; name: string; spotify_id: string | null }

/** Artists played in the last year, most played first, not looked up recently. */
async function candidates(db: Db, now: Date, limit: number): Promise<Candidate[]> {
  const since = new Date(now.getTime() - 365 * 86_400_000).toISOString()
  const retryBefore = new Date(now.getTime() - RETRY_MISSING_MS).toISOString()
  const refreshBefore = new Date(now.getTime() - REFRESH_MS).toISOString()
  return queryRows<Candidate>(db, sql`
    with plays as (
      select a->>'name' as name,
             case when a->>'uri' like 'spotify:artist:%' then split_part(a->>'uri', ':', 3) end as spotify_id
      from event, jsonb_array_elements(case when jsonb_typeof(data->'artists') = 'array' then data->'artists' else '[]'::jsonb end) with ordinality as x(a, i)
      where source = 'spotify' and kind = 'play' and start_at >= ${since} and i = 1 and jsonb_typeof(a) = 'object'
      union all
      select a #>> '{}', null from event, jsonb_array_elements(case when jsonb_typeof(data->'artists') = 'array' then data->'artists' else '[]'::jsonb end) with ordinality as x(a, i)
      where source = 'jellyfin' and kind = 'watch' and data->>'itemType' = 'Audio' and start_at >= ${since} and i = 1
      union all
      select data->>'channel', null from event where source = 'youtube' and kind = 'play' and start_at >= ${since}
    )
    select lower(trim(p.name)) as key, min(p.name) as name, max(p.spotify_id) as spotify_id
    from plays p
    left join artist_genre g on g.key = lower(trim(p.name))
    where coalesce(trim(p.name), '') <> ''
      and (g.key is null
        or (g.mbid is null and g.checked_at < ${retryBefore})
        or g.checked_at < ${refreshBefore})
    group by 1
    order by count(*) desc, 1
    limit ${limit}`)
}

type Genre = { name?: string; count?: number }

/** The artist's MusicBrainz id: through its Spotify page when known, else an exact name match. */
async function findArtist(c: Candidate, fetchFn: typeof fetch, sleep: Sleep): Promise<string | null> {
  if (c.spotify_id) {
    const q = new URLSearchParams({ resource: `https://open.spotify.com/artist/${c.spotify_id}`, inc: 'artist-rels', fmt: 'json' })
    const r = await get<{ relations?: { artist?: { id?: string } }[] }>(`/url?${q}`, fetchFn, sleep)
    const id = r?.relations?.find(x => x.artist?.id)?.artist?.id
    if (id) return id
    await sleep(PACE_MS)
  }
  const q = new URLSearchParams({ query: `artist:"${c.name.replace(/"/g, '')}"`, fmt: 'json', limit: '5' })
  const r = await get<{ artists?: { id: string; name: string; score?: number }[] }>(`/artist/?${q}`, fetchFn, sleep)
  return r?.artists?.find(a => norm(a.name) === c.key && (a.score ?? 0) >= 90)?.id ?? null
}

export function makeMusicbrainzGenres({ perRun = 40, sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms)) }: { perRun?: number; sleep?: (ms: number) => Promise<void> } = {}) {
  return defineJob({
    name: 'musicbrainz-genres',
    cron: '55 * * * *',
    async run({ db, fetch, now }) {
      const list = await candidates(db, now(), perRun)
      let looked = 0
      let found = 0
      let withGenres = 0
      try {
        for (const [i, c] of list.entries()) {
          if (i > 0) await sleep(PACE_MS)
          const mbid = await findArtist(c, fetch, sleep)
          let genres: string[] = []
          if (mbid) {
            await sleep(PACE_MS)
            const a = await get<{ genres?: Genre[] }>(`/artist/${mbid}?inc=genres&fmt=json`, fetch, sleep)
            genres = (a?.genres ?? []).filter(g => g.name)
              .map((g, idx) => ({ name: g.name!, count: g.count ?? 0, idx }))
              .sort((x, y) => y.count - x.count || x.idx - y.idx)
              .slice(0, TOP_GENRES).map(g => g.name)
            found++
            if (genres.length) withGenres++
          }
          await db.insert(artistGenre).values({ key: c.key, name: c.name, spotifyId: c.spotify_id, mbid, genres, checkedAt: now() })
            .onConflictDoUpdate({ target: artistGenre.key, set: { name: c.name, spotifyId: c.spotify_id, mbid, genres, checkedAt: now() } })
          looked++
        }
      } catch (err) {
        if (err instanceof SlowDown) return { looked, found, withGenres, rateLimited: true }
        throw err
      }
      return { looked, found, withGenres }
    },
  })
}

export const musicbrainzGenres = makeMusicbrainzGenres()

/** Stored genres for the given lower-cased artist names (only those with any). */
export async function artistGenres(db: Db, keys: string[]): Promise<Map<string, string[]>> {
  const unique = [...new Set(keys.filter(Boolean))]
  if (!unique.length) return new Map()
  const rows = await queryRows<{ key: string; genres: string[] }>(db, sql`
    select key, genres from artist_genre where key in (${sql.join(unique.map(k => sql`${k}`), sql`, `)}) and cardinality(genres) > 0`)
  return new Map(rows.map(r => [r.key, r.genres]))
}
