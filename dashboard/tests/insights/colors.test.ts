import { createTestDb } from '../helpers/db'
import { getSetting } from '../../server/settings/store'
import { assignSlots, colorsFor } from '../../server/insights/colors'

const e = (key: string, minutes90d = 10) => ({ key, minutes90d })
const eight = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
const full = Object.fromEntries(eight.map((k, i) => [k, i]))

test('new entities take free slots in order', () => {
  expect(assignSlots({}, [e('a'), e('b')])).toEqual({ a: 0, b: 1 })
})

test('colours follow the entity, not its rank', () => {
  expect(assignSlots({ a: 0, b: 1 }, [e('b', 500), e('a', 5)])).toEqual({ a: 0, b: 1 })
})

test('a newcomer takes the lowest free slot, even one between taken slots', () => {
  expect(assignSlots({ a: 0, c: 2 }, [e('a'), e('c'), e('n')])).toEqual({ a: 0, c: 2, n: 1 })
})

test('a ninth entity replaces the least used', () => {
  const entities = eight.map((k, i) => e(k, 100 - i)) // h has the least (93)
  const out = assignSlots(full, [...entities, e('i', 95)])
  expect(out.i).toBe(7)
  expect(out.h).toBeUndefined()
  expect(Object.keys(out)).toHaveLength(8)
})

test('a slot holder missing from the request counts as zero minutes and is replaced first', () => {
  const entities = eight.slice(1).map(k => e(k, 50))
  const out = assignSlots(full, [...entities, e('i', 1)])
  expect(out.i).toBe(0)
  expect(out.a).toBeUndefined()
})

test('a ninth entity with less time than every slot holder stays Other', async () => {
  const db = await createTestDb()
  const entities = eight.map(k => e(k, 100))
  const first = await colorsFor(db, 'projects', entities)
  expect(first).toEqual(full)
  const out = await colorsFor(db, 'projects', [...entities, e('i', 3)])
  expect(out.i).toBeNull()
  expect(out.a).toBe(0)
  expect(await getSetting(db, 'ui.colors.projects')).toEqual(full)
})

test('colorsFor keeps each kind in its own mapping', async () => {
  const db = await createTestDb()
  await colorsFor(db, 'projects', [e('x')])
  expect(await colorsFor(db, 'languages', [e('TypeScript'), e('x')])).toEqual({ TypeScript: 0, x: 1 })
})
