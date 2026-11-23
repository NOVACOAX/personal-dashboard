import { sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { defineJob } from '../../jobs/runner'
import { queryRows } from '../../lib/sql'
import { getSetting, setSetting } from '../../settings/store'
import { SpotifyApiError } from './client'
import { connectedClient } from './jobs'
import { lookupsPausedUntil, pauseLookups } from './lookupPause'
import { pickAlbumImage } from './plays'

const BATCH = 50
const MAX_CALLS = 10
/**
 * Spotify refuses `GET /tracks?ids=` to development-mode apps (403, seen 2026-11-19); single lookups still work.
 * At 300 an hour, 150 ms apart, Spotify answered 429 after 15–40 lookups almost every hour (20–23 Nov), so
 * fewer and slower, and a 429 pauses all lookups until its Retry-After (lookupPause.ts).
 */
const SINGLE_MAX = 120
const SINGLE_PACE_MS = 500
const FORBIDDEN = 'spotify.tracksBatchForbidden'

type Track = { id?: string; album?: { id?: string; images?: { url: string; width?: number | null }[] } | null; artists?: { id?: string }[] } | null

async function writeArt(db: Db, id: string, t: Track): Promise<number> {
  const image = pickAlbumImage(t?.album?.images)
  const uri = `spotify:track:${id}`
  if (!t || !image) {
    await db.execute(sql`update event set data = data || '{"artworkMissing": true}'::jsonb, updated_at = now()
      where source = 'spotify' and kind = 'play' and data->>'uri' = ${uri}`)
    return 0
  }
  const artistIds = (t.artists ?? []).map(a => a.id).filter((x): x is string => typeof x === 'string')
  const patch = JSON.stringify({ albumId: t.album?.id ?? null, albumImage: image })
  const done = await queryRows<{ id: number }>(db, sql`
    update event set
      data = data || ${patch}::jsonb || case
        when jsonb_typeof(data->'artistIds') = 'array' and jsonb_array_length(data->'artistIds') > 0 then '{}'::jsonb
        else jsonb_build_object('artistIds', ${JSON.stringify(artistIds)}::jsonb) end,
      updated_at = now()
    where source = 'spotify' and kind = 'play' and data->>'uri' = ${uri} and data->>'albumImage' is null
    returning id`)
  return done.length
}

/**
 * Export plays carry no art. Each run looks up to 10 × 50 tracks whose plays still lack `albumImage`
 * (`GET /tracks?ids=`) and writes album id, art and artist ids onto every play of that track.
 * A track Spotify no longer knows, or one without art, is marked `artworkMissing` so it isn't asked for again.
 * A 429 stops the run and pauses lookups until Spotify's Retry-After has passed.
 */
export const spotifyArtwork = defineJob({
  name: 'spotify-artwork',
  cron: '40 * * * *',
  async run({ db, fetch, now }) {
    const client = await connectedClient(db, fetch, now)
    if (!client) return { skipped: 'not-connected' }
    const paused = await lookupsPausedUntil(db, now())
    if (paused) return { skipped: 'rate-limited', until: paused }
    let single = (await getSetting<boolean>(db, FORBIDDEN)) === true
    // Most recently played first, so the art people see fills in first.
    const rows = await queryRows<{ uri: string }>(db, sql`
      select data->>'uri' as uri from event
      where source = 'spotify' and kind = 'play'
        and data->>'uri' like 'spotify:track:%'
        and data->>'albumImage' is null
        and coalesce((data->>'artworkMissing')::boolean, false) = false
      group by 1 order by max(start_at) desc
      limit ${single ? SINGLE_MAX : BATCH * MAX_CALLS}`)
    const ids = rows.map(r => r.uri.slice('spotify:track:'.length))

    let calls = 0
    let updated = 0
    if (!single) {
      try {
        for (let i = 0; i < ids.length && calls < MAX_CALLS; i += BATCH) {
          const batch = ids.slice(i, i + BATCH)
          calls++
          const res = await client.get(`/tracks?ids=${batch.join(',')}`)
          const found = new Map<string, Track>()
          for (const t of (res?.tracks ?? []) as Track[]) if (t?.id) found.set(t.id, t)
          for (const id of batch) updated += await writeArt(db, id, found.get(id) ?? null)
        }
      } catch (err) {
        if (err instanceof SpotifyApiError && err.status === 429) {
          return { updated, calls, rateLimited: true, until: await pauseLookups(db, now(), err) }
        }
        if (!(err instanceof SpotifyApiError && err.status === 403)) throw err
        await setSetting(db, FORBIDDEN, true)
        single = true
      }
    }
    if (single) {
      for (const [i, id] of ids.slice(0, SINGLE_MAX).entries()) {
        if (i > 0) await new Promise(r => setTimeout(r, SINGLE_PACE_MS))
        calls++
        try {
          updated += await writeArt(db, id, await client.get(`/tracks/${id}`) as Track)
        } catch (err) {
          if (err instanceof SpotifyApiError && (err.status === 404 || err.status === 400)) await writeArt(db, id, null)
          else if (err instanceof SpotifyApiError && err.status === 429) {
            return { updated, calls, rateLimited: true, until: await pauseLookups(db, now(), err) }
          }
          else throw err
        }
      }
    }
    return { updated, calls }
  },
})
