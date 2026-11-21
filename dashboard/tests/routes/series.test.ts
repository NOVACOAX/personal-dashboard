import type { Db } from '../../server/db/client'
import { createTestDb } from '../helpers/db'
import { callRoute, statusOf } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))

test('an unknown series is a 404', async () => {
  db = await createTestDb()
  expect(await statusOf(callRoute('../../server/api/reading/series/[id].get.ts', { params: { id: '5' } }))).toBe(404)
  expect(await callRoute('../../server/api/reading/series.get.ts', { params: {} })).toEqual([])
})
