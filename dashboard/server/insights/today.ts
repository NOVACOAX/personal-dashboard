import { excludedItemIds, notExcludedSql } from '../sources/jellyfin/excluded'
import { and, desc, eq, lt, sql } from 'drizzle-orm'
import { loadAppNames } from '../settings/appNames'
import type { Db } from '../db/client'
import { event } from '../db/schema'
import { type EventRow, listEvents } from '../events/store'
import { addDays, startOfLocalDay } from '../lib/dates'
import { queryRows } from '../lib/sql'
import type { DayView, LaneKey, Tile, TodayView } from '../../shared/types/insights'
import { type Item, buildDay, clip } from './day'
import { type DoomEntry, doomLabel, getDoomSettings } from './doom'
import { JELLYFIN_TV_APP, laneOf, tvAppOf } from './lanes'
import { tvAppsFrom } from './tvTime'
import { musicDetails } from './music'
import { continueWatching } from './watching'
import { dayWindow } from './window'
import { dailySteps, hourlySteps } from '../health/steps'
import { getAppDevices } from '../settings/appDevices'
import { qualifies, quietKeys, quietScope } from '../reminders/calendar'

const AVG_DAYS = 30
const TOP_APPS = 8

const round1 = (n: number) => Math.round(n * 10) / 10
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const dataOf = (e: EventRow) => e.data as Record<string, unknown>

/** '4 h 12 m' or '48 m': the same wording as the UI's fmtMinutes. */
function fmtMin(min: number): string {
  const total = Math.max(0, Math.round(min))
  const h = Math.floor(total / 60)
  return h > 0 ? `${h} h ${total % 60} m` : `${total} m`
}

type Minutes = { coding: number; music: number; watching: number; mac: number; iphone: number; android: number; tv: number; doomApp: number; doomWeb: number }
const zero = (): Minutes => ({ coding: 0, music: 0, watching: 0, mac: 0, iphone: 0, android: 0, tv: 0, doomApp: 0, doomWeb: 0 })
const PHONE_LANES: ReadonlySet<LaneKey | null> = new Set<LaneKey | null>(['iphone', 'android'])

/**
 * Mean daily minutes over the `AVG_DAYS` local days before `date`, days without data counting as 0.
 * One grouped query: events are attributed to the local day they start on (no midnight clipping),
 * so the mean of the daily sums is the total over the window divided by 30.
 */
async function averages(db: Db, date: string, doomList: DoomEntry[], appsFrom: Date | null): Promise<Minutes> {
  const from = startOfLocalDay(addDays(date, -AVG_DAYS)).toISOString()
  const to = startOfLocalDay(date).toISOString()
  // Whether each group starts on or after the first day of TV apps (Jellyfin on the TV is screen time only before it).
  const appsFromIso = (appsFrom ?? new Date('9999-01-01T00:00:00Z')).toISOString()
  const rows = await queryRows<{ source: string; kind: string; platform: string | null; item_type: string | null; bundle_id: string | null; domain: string | null; client: string | null; device: string | null; music: string | null; owner: string | null; after: boolean; minutes: number }>(db, sql`
    select source, kind, data->>'platform' as platform, data->>'itemType' as item_type,
           data->>'bundleId' as bundle_id, data->>'domain' as domain, data->>'client' as client, data->>'device' as device, data->>'music' as music, data->>'owner' as owner,
           start_at >= ${appsFromIso}::timestamptz as after,
           (coalesce(sum(extract(epoch from (coalesce(end_at, start_at) - start_at))), 0) / 60)::float8 as minutes
    from event e
    where start_at >= ${from}::timestamptz and start_at < ${to}::timestamptz
      and (source <> 'jellyfin' or ${notExcludedSql(await excludedItemIds(db))})
      and ((source = 'wakatime' and kind = 'coding') or (source = 'spotify' and kind = 'play') or (source = 'jellyfin' and kind = 'watch')
        or (source = 'youtube' and kind = 'watch') or (source = 'screentime' and kind = 'app') or (source = 'web' and kind = 'visit'))
    group by 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11`)
  const total = zero()
  for (const r of rows) {
    const min = Number(r.minutes)
    // A stand-in for the stored event, enough for laneOf and doomLabel.
    const e = { source: r.source, kind: r.kind, data: { platform: r.platform, itemType: r.item_type, bundleId: r.bundle_id, domain: r.domain, client: r.client, device: r.device, music: r.music === 'true', owner: r.owner } } as unknown as EventRow
    const lane = laneOf(e)
    if (lane === 'coding' || lane === 'music' || lane === 'watching' || lane === 'mac' || lane === 'iphone' || lane === 'android') total[lane] += min
    if (tvAppOf({ ...e, startAt: r.after && appsFrom ? appsFrom : new Date(0) }, appsFrom)) total.tv += min
    if (PHONE_LANES.has(lane) && doomLabel(e, doomList)) total.doomApp += min
    if (lane === 'web' && doomLabel(e, doomList)) total.doomWeb += min
  }
  for (const k of Object.keys(total) as (keyof Minutes)[]) total[k] = round1(total[k] / AVG_DAYS)
  return total
}

/** Minutes by key, biggest first. */
function ranked(items: Item[], keyOf: (it: Item) => string): { name: string; minutes: number }[] {
  const totals = new Map<string, number>()
  for (const it of items) totals.set(keyOf(it), (totals.get(keyOf(it)) ?? 0) + it.min)
  return [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([name, m]) => ({ name, minutes: round1(m) }))
}

function codingDetails(events: EventRow[], items: Item[]): TodayView['coding'] {
  let ai = 0
  let human = 0
  let cost = 0
  for (const e of events) {
    const d = dataOf(e)
    ai += num(d.ai_additions) + num(d.ai_deletions)
    human += num(d.human_additions) + num(d.human_deletions)
    const c = d.ai_model_costs
    cost += typeof c === 'number' ? num(c) : c && typeof c === 'object' ? Object.values(c).reduce<number>((n, v) => n + num(v), 0) : 0
  }
  return {
    projects: ranked(items, it => str(dataOf(it.e).project) ?? 'Unknown project'),
    aiLines: ai,
    humanLines: human,
    aiCost: Math.round(cost * 10_000) / 10_000,
  }
}

function screenDetails(items: Item[], appNames: Record<string, string | null>, doomList: DoomEntry[], limitMin: number, appsFrom: Date | null): TodayView['screen'] & { androidDoomMinutes: number } {
  const rows = new Map<string, { name: string; device: TodayView['screen']['apps'][number]['device']; minutes: number; doom: boolean }>()
  let appMinutes = 0
  let androidMinutes = 0
  let webMinutes = 0
  for (const it of items) {
    const lane = laneOf(it.e)
    const d = dataOf(it.e)
    const doom = doomLabel(it.e, doomList) !== null
    if (PHONE_LANES.has(lane) && doom) appMinutes += it.min
    if (lane === 'android' && doom) androidMinutes += it.min
    if (lane === 'web' && doom) webMinutes += it.min
    const tvApp = tvAppOf(it.e, appsFrom)
    if (tvApp) {
      const key = `TV\u0000${tvApp}`
      const row = rows.get(key) ?? { name: appNames[tvApp] || (tvApp === JELLYFIN_TV_APP ? 'Jellyfin' : tvApp), device: 'TV' as const, minutes: 0, doom: false }
      row.minutes += it.min
      rows.set(key, row)
      continue
    }
    if (lane !== 'mac' && lane !== 'iphone' && lane !== 'android' && lane !== 'web') continue
    const device = lane === 'mac' ? 'Mac' : lane === 'iphone' ? 'iPhone' : lane === 'android' ? 'Android' : 'Chrome on Mac'
    const id = str(lane === 'web' ? d.domain : d.bundleId) ?? 'unknown'
    const key = `${device}\u0000${id}`
    const row = rows.get(key) ?? { name: lane === 'web' ? id : appNames[id] || id, device, minutes: 0, doom }
    row.minutes += it.min
    rows.set(key, row)
  }
  return {
    apps: [...rows.values()].sort((a, b) => b.minutes - a.minutes).slice(0, TOP_APPS).map(r => ({ ...r, minutes: round1(r.minutes) })),
    doom: { appMinutes: round1(appMinutes), webMinutes: round1(webMinutes), limitMin },
    androidDoomMinutes: round1(androidMinutes),
  }
}

function calendarDetails(events: EventRow[], now: Date, quiet: Set<string>): TodayView['calendar'] {
  return events.filter(e => laneOf(e) === 'calendar').map((e) => {
    const d = dataOf(e)
    const scope = quietScope(e, quiet)
    return {
      start: e.startAt.toISOString(),
      end: d.allDay || !e.endAt ? null : e.endAt.toISOString(),
      title: str(d.title) ?? '(no title)',
      location: str(d.location),
      done: (e.endAt ?? e.startAt) < now,
      externalId: e.externalId,
      seriesId: str(d.seriesId),
      quiet: scope !== null,
      quietScope: scope,
      counts: qualifies(e),
    }
  })
}

/** The newest weigh-in and workout at or before the end of the day, with the weight change since the weigh-in before. */
async function bodyDetails(db: Db, to: Date): Promise<TodayView['body']> {
  const latest = (kind: string, limit: number) => db.select().from(event)
    .where(and(eq(event.source, 'opengym'), eq(event.kind, kind), lt(event.startAt, to)))
    .orderBy(desc(event.startAt), desc(event.id)).limit(limit)
  const [weighIns, workouts] = await Promise.all([latest('weigh-in', 2), latest('workout', 1)])

  const w = weighIns[0]
  const weight = w ? Number(dataOf(w).weight) : NaN
  const before = weighIns[1] ? Number(dataOf(weighIns[1]).weight) : NaN
  const o = workouts[0]
  const od = o ? dataOf(o) : null
  return {
    lastWeighIn: w && Number.isFinite(weight)
      ? { at: w.startAt.toISOString(), weight, unit: str(dataOf(w).unit) ?? 'kg', change: Number.isFinite(before) ? round1(weight - before) : null }
      : null,
    lastWorkout: o && od
      ? { at: o.startAt.toISOString(), name: str(od.name), minutes: typeof od.durationSec === 'number' ? Math.round(od.durationSec / 60) : null, volume: num(od.volume) }
      : null,
  }
}

const PLATFORM_NAMES: Record<string, string> = { ios: 'iPhone', android: 'Android' }
/** iPhone first, then Android, then any other name, as the screen tile orders its devices. */
const rank = (name: string) => { const i = ['iPhone', 'Android'].indexOf(name); return i < 0 ? 2 : i }

/**
 * Today's steps (counted once across phones), the mean of the 30 days before over days that had any steps, and
 * which phone the steps came from: its name, or each platform's share once there are two.
 */
async function stepsTile(db: Db, date: string): Promise<Tile> {
  const [days, devices] = await Promise.all([dailySteps(db, addDays(date, -AVG_DAYS), date), getAppDevices(db)])
  const today = days[days.length - 1]!
  const before = days.slice(0, -1).filter(d => d.steps > 0)
  const avg30 = before.length ? Math.round(before.reduce((n, d) => n + d.steps, 0) / before.length) : null
  if (!today.steps && avg30 === null) return { key: 'steps', minutes: null, count: null, avg30: null, better: 'more', note: 'Comes with the phone app' }
  const shares = new Map<string, number>()
  for (const [id, n] of Object.entries(today.byDevice)) {
    const name = PLATFORM_NAMES[devices[id]?.platform ?? ''] ?? devices[id]?.name ?? id
    shares.set(name, (shares.get(name) ?? 0) + n)
  }
  const ids = Object.keys(today.byDevice)
  const note = ids.length === 1
    ? devices[ids[0]!]?.name ?? ids[0]!
    : [...shares.entries()].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0])).map(([name, n]) => `${name} ${Math.round((n / today.steps) * 100)}%`).join(' · ')
  return { key: 'steps', minutes: null, count: today.steps, avg30, better: 'more', note }
}

export async function buildToday(db: Db, date: string, now = new Date()): Promise<TodayView> {
  const { from, to } = dayWindow(date)
  const doom = await getDoomSettings(db)
  const appsFrom = await tvAppsFrom(db)
  const [day, events, appNames, avg, body, watching, steps, byHour, quiet] = await Promise.all([
    buildDay(db, date, now),
    listEvents(db, { from, to }),
    loadAppNames(db),
    averages(db, date, doom.list, appsFrom),
    bodyDetails(db, to),
    // Looking back from now, or from the end of a past day.
    continueWatching(db, new Date(Math.min(now.getTime(), to.getTime()))),
    stepsTile(db, date),
    hourlySteps(db, date),
    quietKeys(db),
  ])

  const items = events.map(e => clip(e, from, to))
  const laneItems = (key: LaneKey) => items.filter(it => laneOf(it.e) === key)
  const laneMinutes = (v: DayView, key: LaneKey) => v.lanes.find(l => l.key === key)?.minutes ?? 0

  const codingItems = laneItems('coding')
  const coding = codingDetails(codingItems.map(it => it.e), codingItems)
  const { androidDoomMinutes, ...screen } = screenDetails(items, appNames ?? {}, doom.list, doom.limitMin, appsFrom)
  const plays = laneItems('music')
  const music = { songs: plays.length, ...(await musicDetails(db, plays.filter(it => it.e.source === 'spotify'))) }
  const titles = new Set(laneItems('watching').map(it => str(dataOf(it.e).series) ?? str(dataOf(it.e).name) ?? it.e.externalId))

  const mac = laneMinutes(day, 'mac')
  const iphone = laneMinutes(day, 'iphone')
  const android = laneMinutes(day, 'android')
  const tv = items.filter(it => tvAppOf(it.e, appsFrom)).reduce((n, it) => n + it.min, 0)
  const doomMinutes = round1(screen.doom.appMinutes + screen.doom.webMinutes)
  const tiles: Tile[] = [
    { key: 'coding', minutes: laneMinutes(day, 'coding'), avg30: avg.coding, better: 'more', note: coding.projects.length ? plural(coding.projects.length, 'project') : '' },
    { key: 'music', minutes: laneMinutes(day, 'music'), avg30: avg.music, better: 'neutral', note: music.songs ? plural(music.songs, 'song') : '' },
    {
      key: 'screen', minutes: round1(mac + iphone + android + tv), avg30: round1(avg.mac + avg.iphone + avg.android + avg.tv), better: 'less',
      note: mac + iphone + android + tv ? `Mac ${fmtMin(mac)} · iPhone ${fmtMin(iphone)}${android ? ` · Android ${fmtMin(android)}` : ''}${tv ? ` · TV ${fmtMin(tv)}` : ''}` : '',
    },
    {
      key: 'doom', minutes: doomMinutes, avg30: round1(avg.doomApp + avg.doomWeb), better: 'less',
      // The Android phone is named only once it has doom time; until then the phone line is the iPhone's, as before.
      note: `iPhone ${fmtMin(screen.doom.appMinutes - androidDoomMinutes)}${androidDoomMinutes ? ` · Android ${fmtMin(androidDoomMinutes)}` : ''} · Mac web ${fmtMin(screen.doom.webMinutes)}`,
    },
    { key: 'watching', minutes: laneMinutes(day, 'watching'), avg30: avg.watching, better: 'less', note: titles.size ? plural(titles.size, 'title') : '' },
    steps,
  ]

  return { date, tiles, coding, screen, music, calendar: calendarDetails(events, now, quiet), body, watching, steps: { byHour } }
}
