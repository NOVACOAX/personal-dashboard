import { sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { addDays, localDate, startOfLocalDay } from '../lib/dates'
import { queryRows } from '../lib/sql'
import { previousRange, rangeWindow } from '../places/range'
import { datesBetween } from './coding/range'
import type { WeightSeries, WorkoutRow, WorkoutsSummary } from '../../shared/types/workouts'

type Row = { kind: string; start_at: Date | string; end_at: Date | string | null; data: Record<string, unknown> }
type SetRow = { done?: boolean; w?: number; r?: number }
type Exercise = { name?: string | null; category?: string | null; sets?: SetRow[] }
type W = { start: Date; d: Record<string, unknown>; exercises: Exercise[]; kg: number }

const LB = 0.45359237
const asDate = (v: Date | string) => (v instanceof Date ? v : new Date(v))
const round1 = (n: number) => Math.round(n * 10) / 10
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

async function load(db: Db, kind: 'workout' | 'weigh-in', from: Date, to: Date): Promise<Row[]> {
  return queryRows<Row>(db, sql`
    select kind, start_at, end_at, data from event
    where source = 'opengym' and kind = ${kind} and start_at >= ${from.toISOString()} and start_at < ${to.toISOString()}
    order by start_at`)
}

const toKg = (unit: unknown) => (unit === 'lb' || unit === 'lbs' ? LB : 1)
const workoutsOf = (rows: Row[]): W[] => rows.map(r => ({ start: asDate(r.start_at), d: r.data, exercises: Array.isArray(r.data.exercises) ? r.data.exercises as Exercise[] : [], kg: toKg(r.data.unit) }))
const doneSets = (e: Exercise) => (e.sets ?? []).filter(s => s.done)
/** Weight × reps over done sets, in kg; falls back to the stored figure when a workout has no exercise list. */
const volumeOf = (w: W) => (w.exercises.length ? w.exercises.flatMap(doneSets).reduce((v, s) => v + num(s.w) * num(s.r), 0) : num(w.d.volume)) * w.kg

/** The heaviest done set of each exercise (more reps break a tie); a set with no weight is bodyweight. */
function bestSets(ws: W[]): Map<string, { w: number; r: number; unit: string }> {
  const best = new Map<string, { w: number; r: number; unit: string }>()
  for (const x of ws) {
    for (const e of x.exercises) {
      if (!e.name) continue
      for (const s of doneSets(e)) {
        const cur = best.get(e.name)
        const w = num(s.w)
        const r = num(s.r)
        if (!r) continue
        if (!cur || w > cur.w || (w === cur.w && r > cur.r)) best.set(e.name, { w, r, unit: typeof x.d.unit === 'string' ? x.d.unit : 'kg' })
      }
    }
  }
  return best
}
const setText = (b: { w: number; r: number; unit: string }) => (b.w ? `${Math.round(b.w * 10) / 10} ${b.unit} × ${b.r}` : `body × ${b.r}`)

function figures(ws: W[]) {
  return {
    workouts: ws.length,
    minutes: Math.round(ws.reduce((a, w) => a + num(w.d.durationSec), 0) / 60),
    volumeKg: Math.round(ws.reduce((a, w) => a + volumeOf(w), 0)),
    prs: ws.reduce((a, w) => a + num(w.d.prs), 0),
  }
}

type Weigh = { at: Date; kg: number }
const weighsOf = (rows: Row[]): Weigh[] => rows.map(r => ({ at: asDate(r.start_at), kg: round1(num(r.data.weight) * toKg(r.data.unit)) })).filter(x => x.kg > 0)

/** Weights from the phones' health stores (Health Connect / Apple Health), in kg. */
async function phoneWeighs(db: Db, from: Date, to: Date): Promise<Weigh[]> {
  const rows = await queryRows<{ start_at: Date | string; kg: number }>(db, sql`
    select start_at, (data->>'value')::float8 as kg from event
    where source = 'health' and kind = 'weight' and start_at >= ${from.toISOString()} and start_at < ${to.toISOString()}
    order by start_at`)
  return rows.map(r => ({ at: asDate(r.start_at), kg: round1(Number(r.kg)) })).filter(x => x.kg > 0)
}

async function weightAt(db: Db, before: Date): Promise<number | null> {
  const [r] = await queryRows<{ w: number; unit: string | null }>(db, sql`
    select (data->>'weight')::float8 as w, data->>'unit' as unit from event
    where source = 'opengym' and kind = 'weigh-in' and start_at < ${before.toISOString()} order by start_at desc limit 1`)
  return r && Number.isFinite(r.w) ? round1(r.w * toKg(r.unit)) : null
}

async function weightTile(db: Db, from: Date, to: Date): Promise<{ latest: number; change: number | null } | null> {
  const [latest, before] = await Promise.all([weightAt(db, to), weightAt(db, from)])
  return latest === null ? null : { latest, change: before === null ? null : round1(latest - before) }
}

export async function buildWorkouts(db: Db, from: string, to: string): Promise<WorkoutsSummary> {
  const prev = previousRange({ from, to })
  const w = rangeWindow({ from, to })
  const pw = rangeWindow(prev)
  // Training days cover the range, but never less than the 13 weeks ending on its last day.
  const heatFrom = from < addDays(to, -90) ? from : addDays(to, -90)
  const [cur, before, heat, wNow, wPrev, any] = await Promise.all([
    load(db, 'workout', w.from, w.to).then(workoutsOf),
    load(db, 'workout', pw.from, pw.to).then(workoutsOf),
    load(db, 'workout', startOfLocalDay(heatFrom), w.to).then(workoutsOf),
    weightTile(db, w.from, w.to),
    weightTile(db, pw.from, pw.to),
    queryRows<{ n: number }>(db, sql`select 1 as n from event where source = 'opengym' and kind = 'workout' limit 1`),
  ])
  const a = figures(cur)
  const b = figures(before)

  const vol = new Map<string, number>()
  for (const x of heat) vol.set(localDate(x.start), (vol.get(localDate(x.start)) ?? 0) + volumeOf(x))
  const muscles = new Map<string, number>()
  for (const x of cur) for (const e of x.exercises) muscles.set(e.category || 'Other', (muscles.get(e.category || 'Other') ?? 0) + doneSets(e).length)
  const bestNow = bestSets(cur)
  const bestThen = bestSets(before)

  const c = <T>(value: T, previous: T) => ({ value, previous })
  return {
    tiles: {
      workouts: c(a.workouts, b.workouts), minutes: c(a.minutes, b.minutes), volumeKg: c(a.volumeKg, b.volumeKg), prs: c(a.prs, b.prs),
      weight: c(wNow, wPrev),
    },
    trainingDays: datesBetween(heatFrom, to).map(date => ({ date, volume: Math.round(vol.get(date) ?? 0) })),
    recent: [...cur].reverse().slice(0, 10).map((x): WorkoutRow => ({
      at: x.start.toISOString(), name: typeof x.d.name === 'string' ? x.d.name : null,
      exercises: x.exercises.map(e => e.name).filter((n): n is string => Boolean(n)),
      setsDone: num(x.d.setsDone), setsPlanned: num(x.d.setsPlanned),
      minutes: typeof x.d.durationSec === 'number' ? Math.round(x.d.durationSec / 60) : null,
      volume: Math.round(volumeOf(x)), prs: num(x.d.prs),
    })),
    muscles: [...muscles.entries()].filter(([, n]) => n > 0).map(([category, sets]) => ({ category, sets })).sort((x, y) => y.sets - x.sets),
    best: [...bestNow.entries()].sort((x, y) => y[1].w - x[1].w || x[0].localeCompare(y[0])).slice(0, 12).map(([exercise, bst]) => {
      const then = bestThen.get(exercise)
      return { exercise, best: setText(bst), then: then ? setText(then) : null }
    }),
    anyWorkouts: any.length > 0,
  }
}

/**
 * Weigh-ins in [from, to), oldest first: openGym's are the source, and a phone's weight counts only on a local day
 * with no openGym weigh-in (spec §7.6). Shared by the weight chart and the web's health summary.
 */
export async function mergedWeighs(db: Db, from: Date, to: Date): Promise<(Weigh & { from: 'opengym' | 'phone' })[]> {
  const [og, phone] = await Promise.all([load(db, 'weigh-in', from, to).then(weighsOf), phoneWeighs(db, from, to)])
  const ogDays = new Set(og.map(x => localDate(x.at)))
  return [
    ...og.map(x => ({ ...x, from: 'opengym' as const })),
    ...phone.filter(x => !ogDays.has(localDate(x.at))).map(x => ({ ...x, from: 'phone' as const })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime())
}

/** Every weigh-in in the range (kg), and for each day the mean of the weigh-in days in the 7 days up to it. */
export async function weightSeries(db: Db, from: string, to: string): Promise<WeightSeries> {
  const w = rangeWindow({ from, to })
  const since = startOfLocalDay(addDays(from, -6))
  const all = await mergedWeighs(db, since, w.to)
  const byDay = new Map<string, number[]>()
  for (const x of all) byDay.set(localDate(x.at), [...(byDay.get(localDate(x.at)) ?? []), x.kg])
  const dayMean = new Map([...byDay.entries()].map(([d, ks]) => [d, ks.reduce((p, q) => p + q, 0) / ks.length]))
  const avg7: { date: string; weight: number }[] = []
  for (const date of datesBetween(from, to)) {
    const window = datesBetween(addDays(date, -6), date).map(d => dayMean.get(d)).filter((v): v is number => v !== undefined)
    if (window.length) avg7.push({ date, weight: round1(window.reduce((p, q) => p + q, 0) / window.length) })
  }
  return { points: all.filter(x => x.at >= w.from).map(x => ({ at: x.at.toISOString(), weight: x.kg })), avg7, unit: 'kg' }
}
