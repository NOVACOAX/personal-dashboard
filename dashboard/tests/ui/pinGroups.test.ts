import { groupPins } from '../../app/utils/pinGroups'

const p = (x: number, y: number, count = 1) => ({ x, y, count })

test('pins far apart stay on their own', () => {
  const g = groupPins([p(0, 0), p(100, 0)], 48)
  expect(g.map(x => x.members)).toEqual([[0], [1]])
})

test('pins closer than the radius merge, counts add up, and the busiest pin leads', () => {
  const g = groupPins([p(0, 0, 2), p(30, 0, 5), p(200, 200)], 48)
  expect(g).toHaveLength(2)
  expect(g[0]).toMatchObject({ members: [1, 0], count: 7, lead: 1 })
  expect(g[1]).toMatchObject({ members: [2], count: 1, lead: 2 })
})

test('a merged pin sits at the count-weighted centre of its members', () => {
  const [g] = groupPins([p(0, 0, 1), p(40, 0, 3)], 48)
  expect(g!.x).toBe(30)
  expect(g!.y).toBe(0)
})

test('a chain of pins each within the radius of the next merges into one', () => {
  const g = groupPins([p(0, 0), p(40, 0), p(80, 0)], 48)
  expect(g).toHaveLength(1)
  expect(g[0]!.count).toBe(3)
})

test('photo pins leave positioning to maplibre (a position rule makes them drift while zooming)', async () => {
  const { readFile } = await import('node:fs/promises')
  const src = await readFile(new URL('../../app/components/map/MapView.vue', import.meta.url), 'utf8')
  const rules = [...src.matchAll(/:deep\(\.pin\)\s*\{([^}]*)\}/g)].map(m => m[1])
  expect(rules.length).toBeGreaterThan(0)
  for (const r of rules) expect(r).not.toMatch(/(^|;|\s)position\s*:/)
})
