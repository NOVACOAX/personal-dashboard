import { createTestDb } from '../helpers/db'
import { listEvents, replaceWindow, upsertEvents } from '../../server/events/store'

const ev = (id: string, iso: string, kind = 'calendar') =>
  ({ source: 'calendar', kind, externalId: id, startAt: new Date(iso), data: { id } })

test('replaceWindow removes events no longer reported inside the window only', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [ev('a', '2026-11-10T10:00Z'), ev('b', '2026-11-11T10:00Z'), ev('old', '2026-10-01T10:00Z'), ev('k', '2026-11-10T11:00Z', 'other')])
  const r = await replaceWindow(db, 'calendar', ['calendar'], new Date('2026-11-09Z'), new Date('2026-11-20Z'), [ev('a', '2026-11-12T10:00Z')])
  expect(r).toEqual({ upserted: 1, removed: 1 })
  const all = await listEvents(db, { from: new Date('2026-09-01Z'), to: new Date('2026-12-01Z') })
  expect(all.map(e => e.externalId).sort()).toEqual(['a', 'k', 'old'])
  expect(all.find(e => e.externalId === 'a')!.startAt).toEqual(new Date('2026-11-12T10:00Z'))
})

test('replaceWindow can be scoped to an externalId prefix', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [ev('cal1:x', '2026-11-10T10:00Z'), ev('cal2:y', '2026-11-10T10:00Z')])
  await replaceWindow(db, 'calendar', ['calendar'], new Date('2026-11-09Z'), new Date('2026-11-20Z'), [], { prefix: 'cal1:' })
  const all = await listEvents(db, { from: new Date('2026-11-01Z'), to: new Date('2026-12-01Z') })
  expect(all.map(e => e.externalId)).toEqual(['cal2:y'])
})
