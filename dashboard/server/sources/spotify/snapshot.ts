import { sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { queryRows } from '../../lib/sql'
import { putSnapshot } from '../../snapshots/store'
import { SpotifyApiError, type SpotifyClient } from './client'

const RANGES = ['short_term', 'medium_term', 'long_term'] as const
const MAX_ARTISTS_PER_RUN = 500

export async function takeLibrarySnapshot(db: Db, client: SpotifyClient, takenOn: string) {
  const unavailable: string[] = []
  const stored: string[] = []
  async function step(kind: string, load: () => Promise<unknown>) {
    try {
      const data = await load()
      await putSnapshot(db, { source: 'spotify', kind, takenOn, data })
      stored.push(kind)
    } catch (err) {
      if (err instanceof SpotifyApiError && (err.status === 403 || err.status === 404)) unavailable.push(kind)
      else throw err
    }
  }

  await step('me', () => client.get('/me'))
  for (const r of RANGES) await step(`top-artists:${r}`, () => client.paginate(`/me/top/artists?limit=50&time_range=${r}`))
  for (const r of RANGES) await step(`top-tracks:${r}`, () => client.paginate(`/me/top/tracks?limit=50&time_range=${r}`))
  await step('saved-tracks', () => client.paginate('/me/tracks?limit=50'))
  await step('playlists', () => client.paginate('/me/playlists?limit=50'))
  await step('followed-artists', () => client.paginate('/me/following?type=artist&limit=50'))

  const artists = await snapshotNewArtists(db, client, takenOn, unavailable)
  return { stored: stored.length, artists, unavailable }
}

/** Full artist objects (genres, images) for artists seen in plays that have no snapshot yet. */
async function snapshotNewArtists(db: Db, client: SpotifyClient, takenOn: string, unavailable: string[]) {
  const rows = await queryRows<{ id: string }>(db, sql`
    select distinct split_part(a->>'uri', ':', 3) as id
    from event, jsonb_array_elements(event.data->'artists') a
    where event.source = 'spotify' and a->>'uri' like 'spotify:artist:%'
      and not exists (select 1 from snapshot s where s.source = 'spotify' and s.kind = 'artist:' || split_part(a->>'uri', ':', 3))
    limit ${MAX_ARTISTS_PER_RUN}`)
  const ids = rows.map(r => r.id)
  let saved = 0
  const save = async (artist: { id: string }) => {
    await putSnapshot(db, { source: 'spotify', kind: `artist:${artist.id}`, takenOn, data: artist })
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
