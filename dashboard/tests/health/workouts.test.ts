import type { EventRow } from '../../server/events/store'
import { mergeWorkouts } from '../../server/health/workouts'
import { fromLocal } from '../../server/lib/dates'

let id = 0
const ev = (source: string, kind: string, from: string, to: string, data: Record<string, unknown> = {}): EventRow => ({
  id: ++id, source, kind, startAt: fromLocal(`2026-11-22T${from}`), endAt: fromLocal(`2026-11-22T${to}`), utcOffsetMin: 180, device: null,
  externalId: `x${id}`, provisional: false, data, createdAt: new Date(), updatedAt: new Date(),
})
const og = (from: string, to: string) => ev('opengym', 'workout', from, to, { name: 'Push' })
const hw = (from: string, to: string, data: Record<string, unknown>) => ev('health', 'workout', from, to, data)

it('merges a watch workout into the overlapping openGym one', () => {
  const out = mergeWorkouts([og('09:00', '10:00'), hw('09:05', '09:58', { avgHr: 131, kcal: 410 }), hw('18:00', '18:30', {})])
  expect(out.map(e => `${e.source}/${e.kind}`)).toEqual(['opengym/workout', 'health/workout'])
  expect(out[0]!.data).toMatchObject({ name: 'Push', watchAvgHr: 131, watchKcal: 410 })
})

it('keeps a watch workout that overlaps less than half of the shorter one', () => {
  const out = mergeWorkouts([og('09:00', '10:00'), hw('09:50', '10:30', { avgHr: 120 })])
  expect(out).toHaveLength(2)
  expect(out[0]!.data).not.toHaveProperty('watchAvgHr')
})

it('never changes the events it was given, and passes other events through', () => {
  const o = og('09:00', '10:00')
  const other = ev('spotify', 'play', '09:10', '09:13')
  const out = mergeWorkouts([o, other, hw('09:00', '10:00', { avgHr: 100 })])
  expect(o.data).toEqual({ name: 'Push' })
  expect(out).toContain(other)
  expect(out).toHaveLength(2)
})

it('the day timeline shows a merged workout once and a watch-only one by its title', async () => {
  const { createTestDb } = await import('../helpers/db')
  const { upsertEvents } = await import('../../server/events/store')
  const { buildDay } = await import('../../server/insights/day')
  const db = await createTestDb()
  const strip = ({ source, kind, startAt, endAt, externalId, data }: EventRow) => ({ source, kind, startAt, endAt, externalId, data })
  await upsertEvents(db, [og('09:00', '10:00'), hw('09:05', '09:58', { avgHr: 131 }), hw('18:00', '18:30', { title: 'Evening run', type: 'running' })].map(strip))
  const lane = (await buildDay(db, '2026-11-22', new Date('2026-11-23T00:00:00Z'))).lanes.find(l => l.key === 'workout')!
  expect(lane.blocks.map(b => b.label)).toEqual(['Push', 'Evening run'])
  expect(lane.minutes).toBe(90)
})
