// Backlog items 4 and 11 (docs/backlog.md).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createTestDb } from '../helpers/db'
import { listEvents, upsertEvents } from '../../server/events/store'
import { runJob } from '../../server/jobs/runner'
import { getSetting } from '../../server/settings/store'
import { setSourceConfig } from '../../server/lib/sourceConfig'
import { immichPrune, makeImmichPhotos } from '../../server/sources/immich/jobs'
import { startSpotifyImport } from '../../server/sources/spotify/importHistory'

const all = { from: new Date('2000-01-01Z'), to: new Date('2030-01-01Z') }
const asset = (id: string, updatedAt = '2026-11-01T00:00:00.000Z') => ({
  id, type: 'IMAGE', fileCreatedAt: '2026-10-01T07:30:00.000Z', localDateTime: '2026-10-01T10:30:00.000Z', updatedAt,
  isFavorite: false, duration: null, exifInfo: {}, people: [],
})

test('#11 after a full pass, the next pass starts from when the previous one began (catches changes made during it)', async () => {
  const db = await createTestDb()
  await setSourceConfig(db, 'immich', { baseUrl: 'http://im', apiKey: 'k' })
  const fetch = (async (_: unknown, init?: RequestInit) => {
    const page = Number(JSON.parse(String(init?.body)).page)
    return new Response(JSON.stringify({ assets: { items: [asset(`a${page}`, '2026-11-17T23:00:00.000Z')], nextPage: page < 2 ? '2' : null } }), { status: 200 })
  }) as typeof globalThis.fetch
  await runJob(db, makeImmichPhotos({ maxPagesPerRun: 1 }), { fetch, now: () => new Date('2026-11-18T08:00:00Z') })
  await runJob(db, makeImmichPhotos({ maxPagesPerRun: 1 }), { fetch, now: () => new Date('2026-11-18T08:20:00Z') })
  // The pass began at 08:00, so the next one asks for everything updated since shortly before then.
  expect(await getSetting(db, 'immich.sync')).toMatchObject({ updatedAfter: '2026-11-18T07:55:00.000Z', page: 1 })
})

test('#11 the weekly sweep also fills in photos the sync missed', async () => {
  const db = await createTestDb()
  await setSourceConfig(db, 'immich', { baseUrl: 'http://im', apiKey: 'k' })
  await upsertEvents(db, [{ source: 'immich', kind: 'photo', externalId: 'have', startAt: new Date('2026-10-01T07:30:00Z'), data: {} }])
  const fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/api/search/metadata')) return new Response(JSON.stringify({ assets: { items: [{ id: 'have' }, { id: 'missed' }], nextPage: null } }), { status: 200 })
    if (url.includes('/api/assets/missed')) return new Response(JSON.stringify(asset('missed')), { status: 200 })
    return new Response('no', { status: 404 })
  }) as typeof globalThis.fetch
  expect((await runJob(db, immichPrune, { fetch })).stats).toMatchObject({ seen: 2, removed: 0, added: 1 })
  expect((await listEvents(db, all)).map(e => e.externalId).sort()).toEqual(['have', 'missed'])
})

test('#4 a Spotify import runs in the background and reports progress', async () => {
  const db = await createTestDb()
  const bytes = readFileSync(join(__dirname, '../fixtures/spotify/Streaming_History_Audio_2024.json'))
  const { done } = await startSpotifyImport(db, [{ filename: 'Streaming_History_Audio_2024.json', bytes }], mkdtempSync(join(tmpdir(), 'imp-')))
  expect((await getSetting<{ state: string }>(db, 'spotify.import'))?.state).toBe('running')
  await done
  expect(await getSetting(db, 'spotify.import')).toMatchObject({ state: 'done', result: { files: [{ status: 'imported', plays: { saved: 5 } }] } })
})

test('#4 a second import while one is running is refused', async () => {
  const db = await createTestDb()
  const bytes = readFileSync(join(__dirname, '../fixtures/spotify/Streaming_History_Audio_2024.json'))
  const dir = mkdtempSync(join(tmpdir(), 'imp-'))
  const first = await startSpotifyImport(db, [{ filename: 'Streaming_History_Audio_2024.json', bytes }], dir)
  await expect(startSpotifyImport(db, [{ filename: 'x.json', bytes }], dir)).rejects.toThrow('already running')
  await first.done
})
