import { sql } from 'drizzle-orm'
import { createTestDb } from '../helpers/db'
import { deleteEvents, listEvents, upsertEvents } from '../../server/events/store'

test('upsert is idempotent and reports insert vs update', async () => {
  const db = await createTestDb()
  const e = { source: 's', kind: 'k', startAt: new Date('2026-11-17T10:00Z'), externalId: 'a', data: { v: 1 } }
  expect(await upsertEvents(db, [e])).toEqual({ inserted: 1, updated: 0 })
  expect(await upsertEvents(db, [{ ...e, data: { v: 2 } }])).toEqual({ inserted: 0, updated: 1 })
  const rows = await listEvents(db, { from: new Date('2026-11-17Z'), to: new Date('2026-11-18Z') })
  expect(rows).toHaveLength(1)
  expect(rows[0].data).toEqual({ v: 2 })
})

test('the same event twice in one batch is stored once (last copy wins)', async () => {
  const db = await createTestDb()
  const e = { source: 'wakatime', kind: 'coding', startAt: new Date('2026-07-29T12:12:37Z'), externalId: '2026-07-29:prebundled:1785327157.731' }
  expect(await upsertEvents(db, [{ ...e, data: { v: 1 } }, { ...e, data: { v: 2 } }])).toEqual({ inserted: 1, updated: 0 })
  const rows = await listEvents(db, { from: new Date('2026-07-29Z'), to: new Date('2026-07-30Z') })
  expect(rows.map(r => r.data)).toEqual([{ v: 2 }])
})

test('event crossing midnight appears on both days', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [{ source: 'wakatime', kind: 'coding', externalId: 'm',
    startAt: new Date('2026-11-17T23:50Z'), endAt: new Date('2026-11-18T00:10Z'), data: {} }])
  expect(await listEvents(db, { from: new Date('2026-11-17Z'), to: new Date('2026-11-18Z') })).toHaveLength(1)
  expect(await listEvents(db, { from: new Date('2026-11-18Z'), to: new Date('2026-11-19Z') })).toHaveLength(1)
})

test('listEvents filters by source and orders by start', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    { source: 'a', kind: 'k', externalId: '2', startAt: new Date('2026-11-17T12:00Z'), data: {} },
    { source: 'a', kind: 'k', externalId: '1', startAt: new Date('2026-11-17T09:00Z'), data: {} },
    { source: 'b', kind: 'k', externalId: '3', startAt: new Date('2026-11-17T10:00Z'), data: {} },
  ])
  const rows = await listEvents(db, { from: new Date('2026-11-17Z'), to: new Date('2026-11-18Z'), sources: ['a'] })
  expect(rows.map(r => r.externalId)).toEqual(['1', '2'])
})

test('deleteEvents removes only the given ids of that source', async () => {
  const db = await createTestDb()
  const at = new Date('2026-11-17T10:00Z')
  await upsertEvents(db, [
    { source: 'a', kind: 'k', externalId: 'x', startAt: at, data: {} },
    { source: 'b', kind: 'k', externalId: 'x', startAt: at, data: {} },
  ])
  expect(await deleteEvents(db, 'a', ['x'])).toBe(1)
  expect(await deleteEvents(db, 'a', [])).toBe(0)
  const rows = await listEvents(db, { from: new Date('2026-11-17Z'), to: new Date('2026-11-18Z') })
  expect(rows.map(r => r.source)).toEqual(['b'])
})

test('re-sending an unchanged event does not rewrite its row (frequent uploads re-send days of sessions)', async () => {
  const db = await createTestDb()
  const e = { source: 's', kind: 'k', externalId: 'same', startAt: new Date('2026-11-21T08:00:00Z'), endAt: new Date('2026-11-21T08:10:00Z'), data: { a: 1 } }
  await upsertEvents(db, [e])
  const version = async () => ((await db.execute(sql`select xmin::text as v from event where external_id = 'same'`)) as unknown as { rows: { v: string }[] }).rows[0]!.v
  const before = await version()
  expect(await upsertEvents(db, [e])).toEqual({ inserted: 0, updated: 0 })
  expect(await version()).toBe(before)
  expect(await upsertEvents(db, [{ ...e, endAt: new Date('2026-11-21T08:12:00Z') }])).toEqual({ inserted: 0, updated: 1 })
  expect(await version()).not.toBe(before)
})
