import { sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { HOME_TZ, localDate } from '../lib/dates'
import { queryRows } from '../lib/sql'
import { rangeWindow } from '../places/range'
import { mergedWeighs } from '../insights/workouts'
import { getAppDevices } from '../settings/appDevices'
import { dailySteps, hourlySteps } from './steps'
import type { HealthDay, HealthSummary } from '../../shared/types/health'

const round = (n: number, places = 0) => Math.round(n * 10 ** places) / 10 ** places
const asDay = (v: Date | string) => (typeof v === 'string' ? v : localDate(v))

/**
 * The web's health page for local days `from`…`to`: steps as the Today tile counts them, distance and energy with the
 * higher phone each hour (never the sum, like steps), heart rate over the per-minute buckets, resting HR and HRV the
 * day's newest sample, and weight by the weight chart's rule. A day without data gets null, so charts gap.
 */
export async function healthSummary(db: Db, from: string, to: string, today: string): Promise<HealthSummary> {
  const w = rangeWindow({ from, to })
  const window = sql`start_at >= ${w.from.toISOString()}::timestamptz and start_at < ${w.to.toISOString()}::timestamptz`
  const [steps, byHour, [first], perHour, heart, samples, weighs, names] = await Promise.all([
    dailySteps(db, from, to),
    hourlySteps(db, today),
    queryRows<{ first: Date | string | null }>(db, sql`select min(start_at) as first from health_bucket where metric = 'steps'`),
    // Each phone's total per local hour, then the higher phone per hour, added up per day.
    queryRows<{ date: string; metric: string; value: number }>(db, sql`
      with per_device as (
        select metric, device_id, date_trunc('hour', start_at at time zone ${HOME_TZ}) as hour, sum(value) as value
        from health_bucket where metric in ('distance_m', 'active_kcal') and ${window}
        group by 1, 2, 3
      ), best as (select metric, hour, max(value) as value from per_device group by 1, 2)
      select to_char(hour, 'YYYY-MM-DD') as date, metric, sum(value)::float8 as value from best group by 1, 2`),
    queryRows<{ date: string; lo: number; avg: number; hi: number }>(db, sql`
      select to_char(start_at at time zone ${HOME_TZ}, 'YYYY-MM-DD') as date,
        min(coalesce(min, value))::float8 as lo, avg(value)::float8 as avg, max(coalesce(max, value))::float8 as hi
      from health_bucket where metric = 'heart_rate' and ${window} group by 1`),
    queryRows<{ date: string; kind: string; value: number }>(db, sql`
      select distinct on (1, 2) to_char(start_at at time zone ${HOME_TZ}, 'YYYY-MM-DD') as date, kind, (data->>'value')::float8 as value
      from event where source = 'health' and kind in ('resting-hr', 'hrv') and ${window}
      order by 1, 2, start_at desc`),
    mergedWeighs(db, w.from, w.to),
    getAppDevices(db),
  ])
  const firstDay = first?.first ? localDate(new Date(first.first)) : null
  const hourly = new Map(perHour.map(r => [`${r.date}|${r.metric}`, Number(r.value)]))
  const hr = new Map(heart.map(r => [r.date, r]))
  const sampleOf = new Map(samples.map(r => [`${asDay(r.date)}|${r.kind}`, Number(r.value)]))
  // The day's newest weigh-in (they come oldest first).
  const weight = new Map(weighs.map(x => [localDate(x.at), x]))
  const deviceIds = new Set<string>()
  const days: HealthDay[] = steps.map((s) => {
    Object.keys(s.byDevice).forEach(id => deviceIds.add(id))
    const dist = hourly.get(`${s.date}|distance_m`)
    const kcal = hourly.get(`${s.date}|active_kcal`)
    const h = hr.get(s.date)
    const wt = weight.get(s.date)
    return {
      date: s.date,
      steps: firstDay !== null && s.date >= firstDay ? s.steps : null,
      stepsByDevice: s.byDevice,
      distanceKm: dist === undefined ? null : round(dist / 1000, 2),
      activeKcal: kcal === undefined ? null : round(kcal),
      restingHr: sampleOf.has(`${s.date}|resting-hr`) ? round(sampleOf.get(`${s.date}|resting-hr`)!) : null,
      hrvMs: sampleOf.has(`${s.date}|hrv`) ? round(sampleOf.get(`${s.date}|hrv`)!) : null,
      hrMin: h ? round(Number(h.lo)) : null,
      hrAvg: h ? round(Number(h.avg)) : null,
      hrMax: h ? round(Number(h.hi)) : null,
      weightKg: wt ? wt.kg : null,
      weightFrom: wt ? wt.from : null,
    }
  })
  const devices = [...deviceIds].sort().map(id => ({ id, name: names[id]?.name ?? id }))
  return { from, to, days, todayByHour: byHour, devices }
}
