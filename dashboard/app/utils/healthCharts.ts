import type { HealthSummary } from '~~/shared/types/health'

// The health cards' chart data, from the dashboard's summary. Null stays null, so lines gap and bars stay empty.
export type ChartSeries = { dates: string[]; series: { name: string; data: (number | null)[] }[] }

/** Steps a day, one series per phone that sent steps in the range (each minute already counted once). */
export function stepsSeries(s: HealthSummary): ChartSeries {
  return {
    dates: s.days.map(d => d.date),
    series: s.devices.map(dev => ({ name: dev.name, data: s.days.map(d => (d.steps === null ? null : d.stepsByDevice[dev.id] ?? 0)) })),
  }
}

export function heartSeries(s: HealthSummary): ChartSeries {
  return { dates: s.days.map(d => d.date), series: [
    { name: 'Resting heart rate', data: s.days.map(d => d.restingHr) },
    { name: 'HRV', data: s.days.map(d => d.hrvMs) },
  ] }
}

export function energySeries(s: HealthSummary): ChartSeries {
  return { dates: s.days.map(d => d.date), series: [
    { name: 'Active energy', data: s.days.map(d => d.activeKcal) },
    { name: 'Distance', data: s.days.map(d => d.distanceKm) },
  ] }
}

/** Weight per day, openGym weigh-ins and phone weights (days without a weigh-in) as two series. */
export function weightDaySeries(s: HealthSummary): ChartSeries {
  return { dates: s.days.map(d => d.date), series: [
    { name: 'openGym', data: s.days.map(d => (d.weightFrom === 'opengym' ? d.weightKg : null)) },
    { name: 'Phone', data: s.days.map(d => (d.weightFrom === 'phone' ? d.weightKg : null)) },
  ] }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** A chart's day label: '25 Nov', 'Sep' never 'Sept'. */
export const dayLabel = (date: string): string => `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`

/** Each phone's share of the range's steps, in whole percent (0 when there were none). */
export function deviceShares(s: HealthSummary): { id: string; name: string; pct: number }[] {
  const totals = s.devices.map(d => s.days.reduce((a, day) => a + (day.stepsByDevice[d.id] ?? 0), 0))
  const all = totals.reduce((a, b) => a + b, 0)
  return s.devices.map((d, i) => ({ id: d.id, name: d.name, pct: all ? Math.round((totals[i]! / all) * 100) : 0 }))
}

/** The mean of the values that exist; null when none does. */
export function averageOf(values: (number | null)[]): number | null {
  const v = values.filter((x): x is number => x !== null)
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}

/** The latest day that has a value. */
export function newestOf<T extends { date: string; v: number | null }>(days: T[]): T | null {
  for (let i = days.length - 1; i >= 0; i--) if (days[i]!.v !== null) return days[i]!
  return null
}
