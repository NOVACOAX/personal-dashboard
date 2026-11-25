import { excludedItemIds, notExcludedSql } from '../sources/jellyfin/excluded'
import { sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import type { EventRow } from '../events/store'
import { addDays, localDate, startOfLocalDay, tzOffsetMinutes } from '../lib/dates'
import { queryRows } from '../lib/sql'
import { previousRange, rangeWindow } from '../places/range'
import { loadAppNames } from '../settings/appNames'
import { datesBetween } from './coding/range'
import { type DoomEntry, doomLabel, getDoomSettings } from './doom'
import { tvAppOf } from './lanes'
import { tvAppsFrom } from './tvTime'
import type { AppRow, DayHeatCell, DeviceKey, DoomRow, HeatCell, ScreenDevice, ScreenSummary, SiteRow } from '../../shared/types/screentime'

type Row = { source: string; kind: string; start_at: Date | string; end_at: Date | string | null; data: Record<string, unknown> }
/** One stretch of screen use: which device, the app or site, and whether it is on the doom list. `tvApp`: reported by the TV over ADB. */
type U = { start: Date; end: Date; min: number; device: DeviceKey; id: string; doom: string | null; tvApp?: boolean }

const asDate = (v: Date | string) => (v instanceof Date ? v : new Date(v))
const round1 = (n: number) => Math.round(n * 10) / 10
const YOUTUBE_APPS = new Set(['com.google.ios.youtube', 'com.google.ios.youtubemusic', 'com.google.android.youtube', 'com.google.android.apps.youtube.music'])
const isPhone = (d: DeviceKey) => d === 'iphone' || d === 'android'
const DEVICE_NAMES = { mac: 'Mac', iphone: 'iPhone', android: 'Android', tv: 'TV' } as const
const isYoutubeSite = (d: string) => d === 'youtube.com' || d.endsWith('.youtube.com')

async function loadUse(db: Db, from: Date, to: Date, list: DoomEntry[], appsFrom: Date | null): Promise<U[]> {
  const rows = await queryRows<Row>(db, sql`
    select source, kind, start_at, end_at, data from event e
    where start_at >= ${from.toISOString()} and start_at < ${to.toISOString()}
      and ((source = 'screentime' and kind = 'app') or (source = 'web' and kind = 'visit')
        or (source = 'jellyfin' and kind = 'watch' and ${notExcludedSql(await excludedItemIds(db))}))
    order by start_at`)
  const out: U[] = []
  for (const r of rows) {
    const e = { source: r.source, kind: r.kind, data: r.data } as unknown as EventRow
    const start = asDate(r.start_at)
    const end = r.end_at ? asDate(r.end_at) : start
    let device: DeviceKey | null = null
    let id = ''
    const tvApp = tvAppOf({ ...e, startAt: start }, appsFrom)
    if (tvApp) {
      device = 'tv'
      id = tvApp
    } else if (r.source === 'screentime') {
      device = r.data.platform === 'macos' ? 'mac' : r.data.platform === 'ios' ? 'iphone' : r.data.platform === 'android' ? 'android' : null
      id = String(r.data.bundleId ?? '')
    } else if (r.source === 'web') {
      device = 'web'
      id = String(r.data.domain ?? '').toLowerCase().replace(/^www\./, '')
    }
    if (!device || !id) continue
    out.push({
      start, end, min: Math.max(0, end.getTime() - start.getTime()) / 60_000, device, id,
      doom: device === 'tv' ? null : doomLabel(e, list), tvApp: device === 'tv' && r.source === 'screentime',
    })
  }
  return out
}

/** Screen time for a device filter: websites are inside Mac time, so they never add to the total. */
const counts = (u: U, device: ScreenDevice) => u.device !== 'web' && (device === 'all' || u.device === device)
/** Doom time: phone apps and Mac websites (as on Today), narrowed by the device filter. */
const doomApp = (u: U, device: ScreenDevice) => !!u.doom && isPhone(u.device) && (device === 'all' || device === u.device)
const doomWeb = (u: U, device: ScreenDevice) => !!u.doom && u.device === 'web' && (device === 'all' || device === 'mac')
const sum = (us: U[], f: (u: U) => boolean) => round1(us.filter(f).reduce((a, u) => a + u.min, 0))

function figures(us: U[], device: ScreenDevice) {
  const appMin = sum(us, u => doomApp(u, device))
  const webMin = sum(us, u => doomWeb(u, device))
  return {
    total: sum(us, u => counts(u, device)),
    mac: sum(us, u => u.device === 'mac'),
    iphone: sum(us, u => u.device === 'iphone'),
    android: sum(us, u => u.device === 'android'),
    doom: { minutes: round1(appMin + webMin), appMin, webMin },
    youtube: sum(us, u => (isPhone(u.device) && YOUTUBE_APPS.has(u.id)) || (u.device === 'web' && isYoutubeSite(u.id))),
    web: sum(us, u => u.device === 'web'),
  }
}

async function windows(db: Db, from: string, to: string) {
  const prev = previousRange({ from, to })
  const [{ list, limitMin }, appsFrom] = await Promise.all([getDoomSettings(db), tvAppsFrom(db)])
  const w = rangeWindow({ from, to })
  const pw = rangeWindow(prev)
  const [cur, before] = await Promise.all([loadUse(db, w.from, w.to, list, appsFrom), loadUse(db, pw.from, pw.to, list, appsFrom)])
  return { cur, before, list, limitMin }
}

const DEVICE_LABELS: Record<DeviceKey, string> = { ...DEVICE_NAMES, web: 'Chrome on Mac' }

/**
 * The start of the newest iPhone session the Mac helper sent (ISO), or null: how far the iPhone's screen time reaches.
 * The live Shortcuts sessions don't count, since the helper's batch replaces them later.
 */
export async function iphoneSyncedTo(db: Db): Promise<string | null> {
  const [latest] = await queryRows<{ at: Date | string | null }>(db, sql`
    select max(start_at) as at from event where source = 'screentime' and kind = 'app' and data->>'platform' = 'ios'
      and coalesce(data->>'via', '') <> 'shortcuts'`)
  return latest?.at ? asDate(latest.at).toISOString() : null
}

export async function buildScreenSummary(db: Db, from: string, to: string, device: ScreenDevice): Promise<ScreenSummary> {
  const { cur, before, limitMin } = await windows(db, from, to)
  const a = figures(cur, device)
  const b = figures(before, device)
  const perDay = new Map<string, { appMin: number; webMin: number }>()
  for (const u of cur) {
    const d = localDate(u.start)
    const row = perDay.get(d) ?? { appMin: 0, webMin: 0 }
    if (doomApp(u, device)) row.appMin += u.min
    if (doomWeb(u, device)) row.webMin += u.min
    perDay.set(d, row)
  }
  const synced = await iphoneSyncedTo(db)
  const c = <T>(value: T, previous: T) => ({ value, previous })
  return {
    tiles: { total: c(a.total, b.total), mac: c(a.mac, b.mac), iphone: c(a.iphone, b.iphone), android: c(a.android, b.android), doom: c(a.doom, b.doom), youtube: c(a.youtube, b.youtube), web: c(a.web, b.web) },
    iphoneSyncedTo: synced ? localDate(new Date(synced)) : null,
    doomPerDay: datesBetween(from, to).map(date => ({ date, appMin: round1(perDay.get(date)?.appMin ?? 0), webMin: round1(perDay.get(date)?.webMin ?? 0) })),
    limitMin,
    tvFromApps: cur.some(u => u.tvApp),
    devices: (['mac', 'iphone', 'android', 'web', 'tv'] as DeviceKey[]).map(k => ({
      key: k, label: DEVICE_LABELS[k], minutes: sum(cur, u => u.device === k), previous: sum(before, u => u.device === k),
    })),
  }
}

/** Doom-scrolling by label across devices: the phone app and the Mac website add up. */
export async function buildDoom(db: Db, from: string, to: string): Promise<DoomRow[]> {
  const { cur, before, list } = await windows(db, from, to)
  return list.map((entry) => {
    // As on Today and in the summary: the phone app plus the website on the Mac.
    const mine = (us: U[]) => us.filter(u => u.doom === entry.label && (isPhone(u.device) || u.device === 'web'))
    const appMin = sum(mine(cur), u => isPhone(u.device))
    const webMin = sum(mine(cur), u => u.device === 'web')
    const sub = [entry.bundleIds.length ? 'phone app' : null, entry.domains[0] ?? null].filter(Boolean).join(' + ')
    return {
      label: entry.label, appMin, webMin, previous: sum(mine(before), () => true), sub,
      icon: entry.bundleIds[0] ? `/api/images/app-icon/${entry.bundleIds[0]}` : entry.domains[0] ? `/api/images/favicon/${entry.domains[0]}` : null,
    }
  }).filter(r => r.appMin + r.webMin > 0 || r.previous > 0).sort((x, y) => y.appMin + y.webMin - (x.appMin + x.webMin) || y.previous - x.previous)
}

const TOP = 40

/** Apps by time (Mac, the phones and the TV), with the period before. */
export async function buildApps(db: Db, from: string, to: string, device: ScreenDevice): Promise<AppRow[]> {
  const { cur, before } = await windows(db, from, to)
  const names = await loadAppNames(db)
  const key = (u: U) => `${u.device}\u0000${u.id}`
  const keep = (u: U) => u.device !== 'web' && (device === 'all' || u.device === device)
  const prev = new Map<string, number>()
  for (const u of before.filter(keep)) prev.set(key(u), (prev.get(key(u)) ?? 0) + u.min)
  const rows = new Map<string, AppRow>()
  for (const u of cur.filter(keep)) {
    const r = rows.get(key(u)) ?? {
      bundleId: u.id, name: names[u.id] || u.id, device: DEVICE_NAMES[u.device as Exclude<DeviceKey, 'web'>],
      minutes: 0, previous: round1(prev.get(key(u)) ?? 0), icon: u.device === 'tv' ? null : `/api/images/app-icon/${u.id}`,
    }
    r.minutes += u.min
    rows.set(key(u), r)
  }
  return [...rows.values()].map(r => ({ ...r, minutes: round1(r.minutes) })).sort((a, b) => b.minutes - a.minutes).slice(0, TOP)
}

/** Websites by time, with the favicon and whether the site is on the doom list. */
export async function buildSites(db: Db, from: string, to: string): Promise<SiteRow[]> {
  const { cur, before } = await windows(db, from, to)
  const prev = new Map<string, number>()
  for (const u of before.filter(u => u.device === 'web')) prev.set(u.id, (prev.get(u.id) ?? 0) + u.min)
  const rows = new Map<string, SiteRow>()
  for (const u of cur.filter(u => u.device === 'web')) {
    const r = rows.get(u.id) ?? { domain: u.id, minutes: 0, previous: round1(prev.get(u.id) ?? 0), doom: !!u.doom, icon: `/api/images/favicon/${u.id}` }
    r.minutes += u.min
    rows.set(u.id, r)
  }
  return [...rows.values()].map(r => ({ ...r, minutes: round1(r.minutes) })).sort((a, b) => b.minutes - a.minutes).slice(0, TOP)
}

/** Average minutes per weekday (Monday = 0) and local hour over the range; doom time alongside. */
export async function buildHeat(db: Db, from: string, to: string): Promise<HeatCell[]> {
  const { cur } = await windows(db, from, to)
  const cells = Array.from({ length: 7 * 24 }, (_, i) => ({ weekday: Math.floor(i / 24), hour: i % 24, minutes: 0, doomMinutes: 0 }))
  const weekdays = Array<number>(7).fill(0)
  for (const d of datesBetween(from, to)) weekdays[(new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7]!++
  for (const u of cur) {
    const screen = counts(u, 'all')
    const doom = doomApp(u, 'all') || doomWeb(u, 'all')
    if (!screen && !doom) continue
    // Spread the session over the local hours it covers.
    let t = u.start.getTime()
    const end = u.end.getTime()
    while (t < end) {
      const local = new Date(t + tzOffsetMinutes(new Date(t)) * 60_000)
      const nextHour = t + (60 - local.getUTCMinutes()) * 60_000 - local.getUTCSeconds() * 1000 - local.getUTCMilliseconds()
      const stop = Math.min(end, nextHour)
      const cell = cells[((local.getUTCDay() + 6) % 7) * 24 + local.getUTCHours()]!
      const min = (stop - t) / 60_000
      if (screen) cell.minutes += min
      if (doom) cell.doomMinutes += min
      t = stop
    }
  }
  return cells.map(c => ({ ...c, minutes: round1(c.minutes / (weekdays[c.weekday] || 1)), doomMinutes: round1(c.doomMinutes / (weekdays[c.weekday] || 1)) }))
}

/**
 * Screen minutes per local date (for ranges over a month, drawn as week columns), summed as `buildHeat` sums its
 * hours: the same apps and the same doom rule. `saved` is false before screen time was first received.
 */
export async function buildDayHeat(db: Db, from: string, to: string): Promise<DayHeatCell[]> {
  const { cur } = await windows(db, from, to)
  const [first] = await queryRows<{ at: Date | string | null }>(db, sql`
    select min(start_at) as at from event where (source = 'screentime' and kind = 'app') or (source = 'web' and kind = 'visit')`)
  const firstDate = first?.at ? localDate(asDate(first.at)) : null
  const cells = new Map(datesBetween(from, to).map(date => [date, { date, minutes: 0, doomMinutes: 0, saved: firstDate !== null && date >= firstDate }]))
  for (const u of cur) {
    const screen = counts(u, 'all')
    const doom = doomApp(u, 'all') || doomWeb(u, 'all')
    if (!screen && !doom) continue
    // Split at local midnights, so a late session counts on each day it covers.
    let t = u.start.getTime()
    const end = u.end.getTime()
    while (t < end) {
      const date = localDate(new Date(t))
      const stop = Math.min(end, startOfLocalDay(addDays(date, 1)).getTime())
      const cell = cells.get(date)
      const min = (stop - t) / 60_000
      if (cell && screen) cell.minutes += min
      if (cell && doom) cell.doomMinutes += min
      t = stop
    }
  }
  return [...cells.values()].map(c => ({ ...c, minutes: round1(c.minutes), doomMinutes: round1(c.doomMinutes) }))
}

export const isScreenDevice = (v: unknown): v is ScreenDevice => v === 'all' || v === 'mac' || v === 'iphone' || v === 'android' || v === 'tv'
