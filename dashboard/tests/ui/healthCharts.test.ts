import type { HealthDay, HealthSummary } from '../../shared/types/health'
import { energySeries, heartSeries, stepsSeries, weightDaySeries } from '../../app/utils/healthCharts'

const day = (date: string, o: Partial<HealthDay> = {}): HealthDay => ({
  date, steps: null, stepsByDevice: {}, distanceKm: null, activeKcal: null, restingHr: null, hrvMs: null,
  hrMin: null, hrAvg: null, hrMax: null, weightKg: null, weightFrom: null, ...o,
})
const sum = (days: HealthDay[], devices = [{ id: 'a', name: 'Xiaomi' }, { id: 'i', name: 'iPhone' }]): HealthSummary =>
  ({ from: days[0]!.date, to: days.at(-1)!.date, days, todayByHour: Array(24).fill(0), devices })

test('steps: a series per phone; only phones that sent data, 0 on a quiet day, null before any data', () => {
  const s = stepsSeries(sum([day('2026-11-20'), day('2026-11-21', { steps: 100, stepsByDevice: { a: 100 } }), day('2026-11-22', { steps: 0 })]))
  expect(s.dates).toEqual(['2026-11-20', '2026-11-21', '2026-11-22'])
  expect(s.series).toEqual([{ name: 'Xiaomi', data: [null, 100, 0] }, { name: 'iPhone', data: [null, 0, 0] }])
})

test('heart keeps null gaps so the lines break', () => {
  const s = heartSeries(sum([day('2026-11-21', { restingHr: 60, hrvMs: 45 }), day('2026-11-22'), day('2026-11-23', { restingHr: 62 })]))
  expect(s.series).toEqual([{ name: 'Resting heart rate', data: [60, null, 62] }, { name: 'HRV', data: [45, null, null] }])
})

test('energy and distance per day, null when no phone sent any', () => {
  const s = energySeries(sum([day('2026-11-21', { activeKcal: 400, distanceKm: 5.2 }), day('2026-11-22')]))
  expect(s.series).toEqual([{ name: 'Active energy', data: [400, null] }, { name: 'Distance', data: [5.2, null] }])
})

test('weight splits openGym weigh-ins from phone ones', () => {
  const s = weightDaySeries(sum([day('2026-11-21', { weightKg: 78.4, weightFrom: 'opengym' }), day('2026-11-22', { weightKg: 78.9, weightFrom: 'phone' }), day('2026-11-23')]))
  expect(s.series).toEqual([{ name: 'openGym', data: [78.4, null, null] }, { name: 'Phone', data: [null, 78.9, null] }])
})
