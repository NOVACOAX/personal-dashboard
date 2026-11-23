import { createHash } from 'node:crypto'
import { sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { queryRows } from '../../lib/sql'
import { getSetting, setSetting } from '../../settings/store'
import { putSnapshot } from '../../snapshots/store'
import { SpotifyApiError, type SpotifyClient } from './client'
import { lookupsPausedUntil, pauseLookups } from './lookupPause'

const RANGES = ['short_term', 'medium_term', 'long_term'] as const
const MAX_ARTISTS_PER_RUN = 500
const TOP_LIMIT = 200

/* Keep only the fields the dashboard uses; Spotify objects carry ~180-entry market lists, links and image sets. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Obj = any
const smallestImage = (images: Obj[] | undefined) => images?.length ? images[images.length - 1].url : null
const slimArtistRef = (a: Obj) => ({ id: a.id, uri: a.uri, name: a.name })
export const slimTrack = (t: Obj) => t && ({
  id: t.id, uri: t.uri, name: t.name, duration_ms: t.duration_ms, popularity: t.popularity, explicit: t.explicit,
  artists: (t.artists ?? []).map(slimArtistRef),
  album: t.album ? { id: t.album.id, name: t.album.name, release_date: t.album.release_date, image: smallestImage(t.album.images) } : null,
})
export const slimArtist = (a: Obj) => a && ({
  id: a.id, uri: a.uri, name: a.name, genres: a.genres ?? [], popularity: a.popularity,
  followers: a.followers?.total ?? null, image: smallestImage(a.images),
})
const slimPlaylist = (p: Obj) => p && ({
  id: p.id, uri: p.uri, name: p.name, public: p.public, collaborative: p.collaborative,
  owner: p.owner?.display_name ?? p.owner?.id ?? null, tracks: p.tracks?.total ?? p.items?.total ?? null, image: smallestImage(p.images),
})

export async function takeLibrarySnapshot(db: Db, client: SpotifyClient, takenOn: string, now: Date) {
  const unavailable: string[] = []
  const rateLimited: string[] = []
  const unchanged: string[] = []
  const stored: string[] = []
  /** `onlyIfChanged`: skip storing when identical to the last stored copy (big lists that rarely change). */
  async function step(kind: string, load: () => Promise<unknown>, onlyIfChanged = false) {
    try {
      const data = await load()
      if (onlyIfChanged) {
        const hash = createHash('sha256').update(JSON.stringify(data)).digest('hex')
        if ((await getSetting<string>(db, `spotify.hash.${kind}`)) === hash) {
          unchanged.push(kind)
          return
        }
        await setSetting(db, `spotify.hash.${kind}`, hash)
      }
      await putSnapshot(db, { source: 'spotify', kind, takenOn, data })
      stored.push(kind)
    } catch (err) {
      if (err instanceof SpotifyApiError && (err.status === 403 || err.status === 404)) unavailable.push(kind)
      // Rate limited: skip this list today rather than failing the whole snapshot.
      else if (err instanceof SpotifyApiError && err.status === 429) rateLimited.push(kind)
      else throw err
    }
  }

  await step('me', () => client.get('/me'))
  for (const r of RANGES) {
    await step(`top-artists:${r}`, async () => (await client.paginate(`/me/top/artists?limit=50&time_range=${r}`, TOP_LIMIT)).map(slimArtist))
  }
  for (const r of RANGES) {
    await step(`top-tracks:${r}`, async () => (await client.paginate(`/me/top/tracks?limit=50&time_range=${r}`, TOP_LIMIT)).map(slimTrack))
  }
  await step('saved-tracks', async () => (await client.paginate('/me/tracks?limit=50')).map((i: Obj) => ({ added_at: i.added_at, track: slimTrack(i.track) })), true)
  await step('playlists', async () => (await client.paginate('/me/playlists?limit=50')).map(slimPlaylist))
  await step('followed-artists', async () => (await client.paginate('/me/following?type=artist&limit=50')).map(slimArtist))

  let artists = 0
  // Artist lookups are extras: while Spotify has asked for a pause, or when it answers 429, skip them for now.
  if (await lookupsPausedUntil(db, now)) rateLimited.push('artists')
  else {
    try {
      artists = await snapshotNewArtists(db, client, takenOn, unavailable)
    } catch (err) {
      if (!(err instanceof SpotifyApiError && err.status === 429)) throw err
      await pauseLookups(db, now, err)
      rateLimited.push('artists')
    }
  }
  return { stored: stored.length, artists, unavailable, rateLimited, unchanged }
}

/** Full artist objects (genres, images) for artists seen in plays that have no snapshot yet. */
async function snapshotNewArtists(db: Db, client: SpotifyClient, takenOn: string, unavailable: string[]) {
  // Artist ids come from a play's artist URIs (live and recent plays) or its `artistIds` (history plays, once
  // spotify-artwork has looked the track up). The most played artists come first.
  const rows = await queryRows<{ id: string }>(db, sql`
    select id from (
      select split_part(a->>'uri', ':', 3) as id from event, jsonb_array_elements(case when jsonb_typeof(event.data->'artists') = 'array' then event.data->'artists' else '[]'::jsonb end) a
        where event.source = 'spotify' and event.kind = 'play' and a->>'uri' like 'spotify:artist:%'
      union all
      select x #>> '{}' from event, jsonb_array_elements(case when jsonb_typeof(event.data->'artistIds') = 'array' then event.data->'artistIds' else '[]'::jsonb end) x
        where event.source = 'spotify' and event.kind = 'play'
    ) t
    where id <> '' and not exists (select 1 from snapshot s where s.source = 'spotify' and s.kind = 'artist:' || t.id)
    group by id order by count(*) desc
    limit ${MAX_ARTISTS_PER_RUN}`)
  const ids = rows.map(r => r.id)
  let saved = 0
  const save = async (artist: { id: string }) => {
    await putSnapshot(db, { source: 'spotify', kind: `artist:${artist.id}`, takenOn, data: slimArtist(artist) })
    saved++
  }
  let batchClosed = false
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50)
    if (!batchClosed) {
      try {
        const res = await client.get(`/artists?ids=${chunk.join(',')}`)
        for (const a of res?.artists ?? []) if (a) await save(a)
        continue
      } catch (err) {
        if (!(err instanceof SpotifyApiError && err.status === 403)) throw err
        batchClosed = true
      }
    }
    for (const id of chunk) {
      try {
        await save(await client.get(`/artists/${id}`))
      } catch (err) {
        if (err instanceof SpotifyApiError && (err.status === 403 || err.status === 404)) {
          if (!unavailable.includes('artists')) unavailable.push('artists')
          return saved
        }
        throw err
      }
    }
  }
  return saved
}
