import type { Db } from '../../server/db/client'
import { insertPerson } from '../../server/people/store'
import { createTestDb } from '../helpers/db'
import { photo } from '../helpers/people'
import { callRoute, statusOf } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))
beforeEach(async () => { db = await createTestDb() })

type Page = { ids: string[]; total: number }
const photos = (id: number, query: Record<string, string> = {}) =>
  callRoute<Page>('../../server/api/persons/[id]/photos.get.ts', { params: { id: String(id) }, query })

test('photos together, newest first, filtered by month, year and place, and paged', async () => {
  const p = await insertPerson(db, { name: 'Amani Test', immichPersonId: 'i1' })
  const jan = await photo(db, '2025-01-10T10:00:00Z', ['i1'], { city: 'Nairobi', country: 'Kenya' })
  const mar1 = await photo(db, '2026-03-05T10:00:00Z', ['i1'], { city: 'Kampala', country: 'Uganda' })
  const mar2 = await photo(db, '2026-03-06T10:00:00Z', ['i1', 'i2'], { city: 'Nairobi', country: 'Kenya' })
  const nowhere = await photo(db, '2026-04-01T10:00:00Z', ['i1'])
  await photo(db, '2026-03-07T10:00:00Z', ['i2'])
  expect(await photos(p.id)).toEqual({ ids: [nowhere, mar2, mar1, jan], total: 4 })
  expect(await photos(p.id, { month: '2026-03' })).toEqual({ ids: [mar2, mar1], total: 2 })
  expect(await photos(p.id, { year: '2025' })).toEqual({ ids: [jan], total: 1 })
  expect(await photos(p.id, { place: encodeURIComponent('Nairobi|Kenya') })).toEqual({ ids: [mar2, jan], total: 2 })
  expect(await photos(p.id, { place: encodeURIComponent('Nairobi|Kenya'), month: '2026-03' })).toEqual({ ids: [mar2], total: 1 })
  expect(await photos(p.id, { offset: '1', limit: '1' })).toEqual({ ids: [mar2], total: 4 })
})

test('a profile without an Immich person has no photos; bad filters and removed profiles are refused', async () => {
  const c = await insertPerson(db, { name: 'Baraka Sample' })
  const gone = await insertPerson(db, { name: 'Chiku Example', immichPersonId: 'i3', hiddenAt: new Date() })
  expect(await photos(c.id)).toEqual({ ids: [], total: 0 })
  expect(await statusOf(photos(c.id, { month: '2026-3' }))).toBe(400)
  expect(await statusOf(photos(c.id, { limit: '500' }))).toBe(400)
  expect(await statusOf(photos(gone.id))).toBe(404)
  expect(await statusOf(photos(999))).toBe(404)
})
