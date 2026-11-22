import { type TrailPoint, cleanTrail, collapseStays } from '../../../server/sources/owntracks/trail'
import { createTestDb } from '../../helpers/db'
import { upsertEvents } from '../../../server/events/store'
import { trailBetween } from '../../../server/sources/owntracks/jobs'

const HOME = { lat: -1.28, lon: 36.82 }
const T0 = Date.parse('2026-11-18T18:00:00Z')
const p = (min: number, lat: number, lon: number, acc: number | null = 5): TrailPoint => ({ device: 'phone', at: new Date(T0 + min * 60_000), lat, lon, acc })
/** Deterministic wobble: 50–120 m off home, every 15–20 minutes, for 6 hours. */
function wobble(): TrailPoint[] {
  const out: TrailPoint[] = []
  for (let i = 0, t = 0; t < 360; i++, t += 15 + (i % 6)) {
    const m = 50 + ((i * 37) % 71) // 50..120 m
    const ang = (i * 73) % 360
    out.push(p(t, HOME.lat + (m / 111_000) * Math.cos(ang), HOME.lon + (m / 111_000) * Math.sin(ang)))
  }
  return out
}
const homeStay = { start: new Date(T0), end: new Date(T0 + 360 * 60_000), ...HOME }

test('a long home stay with 50–120 m wobble every 15–20 min gives one point', () => {
  const raw = wobble()
  expect(raw.length).toBeGreaterThan(15)
  const inside = cleanTrail(collapseStays(raw, [homeStay]))
  expect(inside).toHaveLength(1)
  expect(inside[0]).toMatchObject({ lat: HOME.lat, lon: HOME.lon, at: raw[0]!.at })
})

test('travel between two stays keeps its points', () => {
  const work = { lat: -1.30, lon: 36.80 }
  const trip = [p(361, -1.285, 36.815), p(366, -1.29, 36.81), p(371, -1.295, 36.805)]
  const atWork = [p(380, work.lat, work.lon), p(400, work.lat + 0.0005, work.lon)]
  const out = collapseStays([...wobble(), ...trip, ...atWork], [homeStay, { start: new Date(T0 + 380 * 60_000), end: new Date(T0 + 420 * 60_000), ...work }])
  expect(out.map(x => x.at.getTime())).toEqual([T0, ...trip.map(x => x.at.getTime()), T0 + 380 * 60_000])
  expect(out[out.length - 1]).toMatchObject(work)
})

test('no stays → unchanged', () => {
  const raw = wobble()
  expect(collapseStays(raw, [])).toEqual(raw)
})

test('trailBetween draws a stay as one dot', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    ...wobble().map((x, i) => ({ source: 'owntracks', kind: 'location', startAt: x.at, device: 'phone', externalId: `l${i}`, data: { lat: x.lat, lon: x.lon, acc: 5 } })),
    { source: 'owntracks', kind: 'stay', startAt: homeStay.start, endAt: homeStay.end, externalId: 'stay1', data: { ...HOME, minutes: 360 } },
  ])
  const from = new Date(T0 - 60_000)
  const to = new Date(T0 + 400 * 60_000)
  expect(await trailBetween(db, from, to)).toHaveLength(1)
  expect((await trailBetween(db, from, to, { raw: true })).length).toBe(wobble().length)
})
