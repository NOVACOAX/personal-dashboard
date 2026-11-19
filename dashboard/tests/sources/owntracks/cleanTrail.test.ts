import { cleanTrail, type TrailPoint } from '../../../server/sources/owntracks/trail'
import { haversineM } from '../../../server/sources/owntracks/stays'

const HOME = { lat: -1.24995, lon: 36.66365 }
const T0 = Date.parse('2026-11-19T00:25:00Z')
const M_PER_DEG = 111_320
// A fixed pseudo-random sequence, so the test is the same every run.
let seed = 7
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646 }
const at = (min: number) => new Date(T0 + min * 60_000)
const off = (p: { lat: number; lon: number }, northM: number, eastM: number) => ({ lat: p.lat + northM / M_PER_DEG, lon: p.lon + eastM / M_PER_DEG })
const length = (t: TrailPoint[]) => t.slice(1).reduce((m, p, i) => m + haversineM(t[i]!.lat, t[i]!.lon, p.lat, p.lon), 0)

/** A phone lying at home for `minutes`: ±15 m wobble each minute and a 60–110 m jump now and then, all claiming 4 m accuracy. */
function homeDay(minutes: number, device = 'android'): TrailPoint[] {
  return Array.from({ length: minutes }, (_, i) => {
    const spike = i % 37 === 11
    const r = spike ? 60 + rnd() * 50 : rnd() * 15
    const a = rnd() * 2 * Math.PI
    return { device, at: at(i), ...off(HOME, r * Math.cos(a), r * Math.sin(a)), acc: 4 }
  })
}

test('a day at home collapses to a dot instead of a scribble', () => {
  const raw = homeDay(540)
  expect(length(raw)).toBeGreaterThan(5_000) // what the map and the distance tile showed
  const clean = cleanTrail(raw)
  expect(length(clean)).toBeLessThan(60)
  expect(clean.length).toBeLessThanOrEqual(3)
})

test('a real trip keeps its shape and length', () => {
  // 5 km due north over 30 minutes, with the same ±15 m wobble, then 2 hours at work.
  const trip: TrailPoint[] = Array.from({ length: 31 }, (_, i) => {
    const a = rnd() * 2 * Math.PI
    const r = rnd() * 15
    return { device: 'iphone', at: at(i), ...off(HOME, (5_000 * i) / 30 + r * Math.cos(a), r * Math.sin(a)), acc: 8 }
  })
  const work = off(HOME, 5_000, 0)
  const stay: TrailPoint[] = Array.from({ length: 120 }, (_, i) => ({ device: 'iphone', at: at(31 + i), ...off(work, rnd() * 20 - 10, rnd() * 20 - 10), acc: 8 }))
  const clean = cleanTrail([...trip, ...stay])
  expect(length(clean)).toBeGreaterThan(4_700)
  expect(length(clean)).toBeLessThan(5_300)
  expect(clean.length).toBeGreaterThanOrEqual(25)
  expect(clean.at(-1)!.at.getTime()).toBeGreaterThanOrEqual(at(30).getTime())
})

test('rough fixes and impossible jumps are dropped', () => {
  const clean = cleanTrail([
    { device: 'iphone', at: at(0), ...HOME, acc: 8 },
    { device: 'iphone', at: at(1), ...off(HOME, 400, 0), acc: 900 }, // a cell-tower fix
    { device: 'iphone', at: at(2), ...off(HOME, 20_000, 0), acc: 10 }, // 20 km in a minute
    { device: 'iphone', at: at(3), ...off(HOME, 2, 1), acc: 8 },
    { device: 'iphone', at: at(20), ...off(HOME, 1_500, 0), acc: 8 }, // a real move
  ])
  expect(clean.map(p => p.at.getTime())).toEqual([at(0).getTime(), at(20).getTime()])
})

test('a trail of one or no points comes back as is', () => {
  expect(cleanTrail([])).toEqual([])
  const one = [{ device: 'iphone', at: at(0), ...HOME, acc: 5 }]
  expect(cleanTrail(one)).toEqual(one)
})
