import { sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { HOME_TZ, addDays, startOfLocalDay } from '../lib/dates'
import { queryRows } from '../lib/sql'
import { datesBetween } from '../insights/coding/range'

export type DaySteps = { date: string; steps: number; byDevice: Record<string, number> }

/**
 * Steps per local day, `from` to `to` inclusive (every day present, 0 when none). Each phone already sends its own
 * health store's combined count per minute, so for each minute the higher phone wins (never the sum): carrying both
 * phones counts the walk once (spec §7.3). The minute is credited to the device with the higher count, the
 * lexically first device id on a tie.
 */
/** The steps of each minute in [from, to) local days: the higher phone's count, the first device id on a tie. */
const bestMinutes = (from: string, to: string) => sql`
    with best as (
      select distinct on (start_at) start_at, device_id, value
      from health_bucket
      where metric = 'steps' and start_at >= ${startOfLocalDay(from).toISOString()}::timestamptz
        and start_at < ${startOfLocalDay(addDays(to, 1)).toISOString()}::timestamptz
      order by start_at, value desc, device_id
    )`

export async function dailySteps(db: Db, from: string, to: string): Promise<DaySteps[]> {
  const rows = await queryRows<{ date: string; device_id: string; steps: number }>(db, sql`
    ${bestMinutes(from, to)}
    select to_char(start_at at time zone ${HOME_TZ}, 'YYYY-MM-DD') as date, device_id, sum(value)::float8 as steps
    from best group by 1, 2`)
  const days = new Map(datesBetween(from, to).map(date => [date, { date, steps: 0, byDevice: {} as Record<string, number> }]))
  for (const r of rows) {
    const day = days.get(r.date)
    if (!day) continue
    const n = Math.round(Number(r.steps))
    day.steps += n
    day.byDevice[r.device_id] = n
  }
  return [...days.values()]
}

/** Steps in each local hour (0–23) of `date`, counted as `dailySteps` counts them, so the hours add up to the day. */
export async function hourlySteps(db: Db, date: string): Promise<number[]> {
  const rows = await queryRows<{ hour: number; device_id: string; steps: number }>(db, sql`
    ${bestMinutes(date, date)}
    select extract(hour from start_at at time zone ${HOME_TZ})::int as hour, device_id, sum(value)::float8 as steps
    from best group by 1, 2`)
  const hours: number[] = Array(24).fill(0)
  // Rounded per device and hour, as dailySteps rounds per device and day: whole-step counts add up the same.
  for (const r of rows) hours[Number(r.hour)] += Math.round(Number(r.steps))
  return hours
}
