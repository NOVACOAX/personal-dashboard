import { createTestDb } from '../../helpers/db'
import { fakeFetch } from '../../helpers/fetch'
import { listEvents } from '../../../server/events/store'
import { runJob } from '../../../server/jobs/runner'
import { getSetting } from '../../../server/settings/store'
import { setSourceConfig } from '../../../server/lib/sourceConfig'
import { snapshot } from '../../../server/db/schema'
import { immichPeople, immichPhotos, makeImmichPhotos } from '../../../server/sources/immich/jobs'
import { assetToEvent } from '../../../server/sources/immich/map'

const asset = (id: string, over: Record<string, unknown> = {}) => ({
  id, type: 'IMAGE', fileCreatedAt: '2026-11-17T07:30:00.000Z', localDateTime: '2026-11-17T10:30:00.000Z',
  updatedAt: '2026-11-17T08:00:00.000Z', isFavorite: false, width: 4000, height: 3000, duration: null,
  exifInfo: { latitude: -1.2864, longitude: 36.8172, city: 'Nairobi', state: 'Nairobi', country: 'Kenya', timeZone: 'Africa/Nairobi' },
  people: [{ id: 'p1', name: 'Alex' }, { id: 'p2', name: '' }],
  ...over,
})
const page = (items: unknown[], nextPage: string | null) => ({ assets: { items, nextPage, total: items.length, count: items.length }, albums: { items: [] } })
const all = { from: new Date('2026-01-01Z'), to: new Date('2027-01-01Z') }

async function setup() {
  const db = await createTestDb()
  await setSourceConfig(db, 'immich', { baseUrl: 'http://im', apiKey: 'k' })
  return db
}

test('asset maps to a photo event with place and person ids only', () => {
  const e = assetToEvent(asset('a1') as never)
  expect(e).toMatchObject({
    source: 'immich', kind: 'photo', externalId: 'a1', startAt: new Date('2026-11-17T07:30:00Z'),
    data: { assetId: 'a1', lat: -1.2864, lon: 36.8172, city: 'Nairobi', country: 'Kenya', personIds: ['p1', 'p2'], localTime: '2026-11-17T10:30:00' },
  })
  expect(JSON.stringify(e)).not.toContain('Alex')
})

test('video maps to video kind with duration (Immich 3.1: milliseconds as a number)', () => {
  const e = assetToEvent(asset('v1', { type: 'VIDEO', duration: 65_500 }) as never)
  expect(e).toMatchObject({ kind: 'video', endAt: new Date('2026-11-17T07:31:05.500Z'), data: { durationSec: 65.5 } })
})

test('older Immich duration text still works', () => {
  const e = assetToEvent(asset('v2', { type: 'VIDEO', duration: '0:01:05.500000' }) as never)
  expect(e.data.durationSec).toBe(65.5)
})

test('asset without location has null place fields', () => {
  const e = assetToEvent(asset('n1', { exifInfo: { latitude: null, longitude: null, city: null, state: null, country: null } }) as never)
  expect(e.data).toMatchObject({ lat: null, lon: null, city: null })
})

test('job pages through results, caps pages per run, then advances the updated-after cursor', async () => {
  const db = await setup()
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}'))
    const p = Number(body.page ?? 1)
    const items = [asset(`a${p}`, { updatedAt: `2026-11-1${p}T00:00:00.000Z` })]
    return new Response(JSON.stringify(page(items, p < 3 ? String(p + 1) : null)), { status: 200 })
  }) as typeof globalThis.fetch

  const job = makeImmichPhotos({ maxPagesPerRun: 2 })
  const first = await runJob(db, job, { fetch, now: () => new Date('2026-11-18T00:00:00Z') })
  expect(first.stats).toMatchObject({ pages: 2, saved: 2, done: false })
  const second = await runJob(db, job, { fetch })
  expect(second.stats).toMatchObject({ pages: 1, saved: 1, done: true })
  // The pass began at the first run (2026-11-18T00:00Z); the next pass re-reads from 5 minutes before that.
  expect(await getSetting(db, 'immich.sync')).toMatchObject({ updatedAfter: '2026-11-17T23:55:00.000Z', page: 1 })
  expect(await listEvents(db, all)).toHaveLength(3)
}, 20000)

test('search sends the api key and asks for exif and people', async () => {
  const db = await setup()
  const fetch = fakeFetch({ '/api/search/metadata': page([], null) })
  await runJob(db, immichPhotos, { fetch })
  expect((fetch.calls[0].init!.headers as Record<string, string>)['x-api-key']).toBe('k')
  expect(JSON.parse(String(fetch.calls[0].init!.body))).toMatchObject({ withExif: true, withPeople: true, page: 1, size: 250 })
})

test('people snapshot stores names separately so renames need no recollect', async () => {
  const db = await setup()
  const fetch = fakeFetch({ '/api/people': { people: [{ id: 'p1', name: 'Alex', birthDate: null, isHidden: false, thumbnailPath: '/x' }], total: 1, hasNextPage: false } })
  await runJob(db, immichPeople, { fetch, now: () => new Date('2026-11-18T09:00:00Z') })
  const [s] = await db.select().from(snapshot)
  expect(s).toMatchObject({ source: 'immich', kind: 'people', takenOn: '2026-11-18', data: [{ id: 'p1', name: 'Alex', birthDate: null, isHidden: false }] })
})
