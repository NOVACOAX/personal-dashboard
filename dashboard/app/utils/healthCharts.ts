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
