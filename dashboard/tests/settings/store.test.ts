import { createTestDb } from '../helpers/db'
import { getSetting, setSetting } from '../../server/settings/store'
import { putSnapshot } from '../../server/snapshots/store'
import { snapshot } from '../../server/db/schema'

test('settings round-trip and missing key is null', async () => {
  const db = await createTestDb()
  expect(await getSetting(db, 'nope')).toBeNull()
  await setSetting(db, 'k', { a: 1 })
  expect(await getSetting(db, 'k')).toEqual({ a: 1 })
  await setSetting(db, 'k', true)
  expect(await getSetting(db, 'k')).toBe(true)
})

test('putSnapshot replaces the same source/kind/day', async () => {
  const db = await createTestDb()
  await putSnapshot(db, { source: 's', kind: 'k', takenOn: '2026-11-17', data: { v: 1 } })
  await putSnapshot(db, { source: 's', kind: 'k', takenOn: '2026-11-17', data: { v: 2 } })
  await putSnapshot(db, { source: 's', kind: 'k', takenOn: '2026-11-18', data: { v: 3 } })
  const rows = await db.select().from(snapshot).orderBy(snapshot.takenOn)
  expect(rows.map(r => r.data)).toEqual([{ v: 2 }, { v: 3 }])
})

test('setting a key to null removes it', async () => {
  const db = await createTestDb()
  await setSetting(db, 'k', 'v')
  await setSetting(db, 'k', null)
  expect(await getSetting(db, 'k')).toBeNull()
})
