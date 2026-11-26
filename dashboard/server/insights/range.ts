import { z } from 'zod'
import type { Db } from '../db/client'
import { type EventRow, listEvents } from '../events/store'
import { mergeWorkouts } from '../health/workouts'
import { addDays, startOfLocalDay } from '../lib/dates'
import { listPlaces, listStayRows } from '../places/store'
import { previousRange, rangeWindow } from '../places/range'
import { mergeRanges, trailPoints } from '../places/summary'
import type { LaneKey, RangeDay, RangeMinutes, RangeStripKey, RangeView } from '../../shared/types/insights'
import { clip } from './day'
import { type DoomEntry, doomLabel, getDoomSettings } from './doom'
import { PIN_LANES, laneOf } from './lanes'
import { readingEventsCountedOnce } from './readingOverlap'
import { type ListedPhoto, photoOf, videoLengths } from './photos'
import { YmdDay } from './window'

export const MAX_RANGE_DAYS = 42
const MIN = 60_000
const DAY_MIN = 24 * 60
const STRIP_STEP = 10
const MAX_PHOTO_IDS = 8
const STRIP_KEYS: RangeStripKey[] = ['coding', 'music', 'watching', 'doom', 'home', 'away']

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)

/** `?from=YYYY-MM-DD&to=YYYY-MM-DD`, both days included, at most 42 days. */
export const TimelineRangeQuery = z.object({ from: YmdDay, to: YmdDay })
  .refine(q => q.to >= q.from, 'to must not be before from')
  .refine(q => daysBetween(q.from, q.to) + 1 <= MAX_RANGE_DAYS, `Range must be at most ${MAX_RANGE_DAYS} days`)

type Ms = [number, number]
type Window = { from: Date; to: Date }
type Slice = { day: number; lane: LaneKey; doom: boolean; start: number; end: number; min: number }

const round1 = (n: number) => Math.round(n * 10) / 10
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const dataOf = (e: EventRow) => e.data as Record<string, unknown>

/** Index of the last window starting at or before `ms` (0 when it is before all of them). */
function windowAt(windows: Window[], ms: number): number {
  let lo = 0
  let hi = windows.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (windows[mid].from.getTime() <= ms) lo = mid
    else hi = mid - 1
  }
  return lo
}

/**
 * Each duration event cut to every window it touches. Pins (photos, weigh-ins) and stays have no
 * duration here. Doom is the same rule as the Today tile: phone apps (iPhone, Android) and websites on the doom list;
 * Mac apps are not counted.
 */
function* slices(events: EventRow[], windows: Window[], doomList: DoomEntry[]): Generator<Slice> {
  for (const e of events) {
    if (e.source === 'owntracks' && e.kind === 'stay') continue
    const lane = laneOf(e)
    if (!lane || PIN_LANES.has(lane)) continue
    const doom = (lane === 'iphone' || lane === 'android' || lane === 'web') && doomLabel(e, doomList) !== null
    const startMs = e.startAt.getTime()
    if ((e.endAt ?? e.startAt).getTime() <= startMs) continue
    for (let i = windowAt(windows, startMs); i < windows.length && windows[i].from.getTime() < (e.endAt ?? e.startAt).getTime(); i++) {
      const it = clip(e, windows[i].from, windows[i].to)
      if (it.min > 0) yield { day: i, lane, doom, start: it.start.getTime(), end: it.end.getTime(), min: it.min }
    }
  }
}

const addMinutes = (m: Record<string, number>, s: Slice) => {
  m[s.lane] = (m[s.lane] ?? 0) + s.min
  if (s.doom) m.doom = (m.doom ?? 0) + s.min
}

/** One decimal, and no keys without time. */
function tidy(m: Record<string, number>): RangeMinutes {
  const out: RangeMinutes = {}
  for (const [k, v] of Object.entries(m)) if (round1(v) > 0) out[k as keyof RangeMinutes] = round1(v)
  return out
}

/** Minutes of the day, each start snapped down and each end up to a 10-minute mark; touching ranges merged. */
function strip(ranges: Ms[], dayFrom: number): [number, number][] {
  const snapped = ranges.map(([s, e]): [number, number] => [
    Math.max(0, Math.floor((s - dayFrom) / MIN / STRIP_STEP) * STRIP_STEP),
    Math.min(DAY_MIN, Math.ceil((e - dayFrom) / MIN / STRIP_STEP) * STRIP_STEP),
  ])
  return mergeRanges(snapped.filter(([s, e]) => e > s))
}

/** The part of [span] that is not inside any (merged, sorted) hole. */
function subtract([from, to]: Ms, holes: Ms[]): Ms[] {
  const out: Ms[] = []
  let cursor = from
  for (const [s, e] of holes) {
    if (e <= cursor) continue
    if (s >= to) break
    if (s > cursor) out.push([cursor, s])
    cursor = Math.max(cursor, e)
  }
  if (cursor < to) out.push([cursor, to])
  return out
}

const isFavorite = (e: EventRow) => dataOf(e).isFavorite === true

/** The day's favourite photo (first by time), otherwise its middle one. */
function pickPhotoId(photos: { e: EventRow; p: ListedPhoto }[]): string | null {
  if (!photos.length) return null
  return (photos.find(x => isFavorite(x.e)) ?? photos[Math.floor(photos.length / 2)]).p.id
}

/** At most 8: favourites (newest first), then the rest spread evenly over the range in time order. */
function pickPhotoIds(photos: { e: EventRow; p: ListedPhoto }[]): string[] {
  const favs = photos.filter(x => isFavorite(x.e)).reverse().slice(0, MAX_PHOTO_IDS)
  const others = photos.filter(x => !isFavorite(x.e))
  const room = MAX_PHOTO_IDS - favs.length
  const spread = others.length <= room ? others : Array.from({ length: room }, (_, i) => others[Math.floor((i + 0.5) * others.length / room)])
  return [...favs, ...spread].map(x => x.p.id)
}

function topCity(photos: { e: EventRow }[]): string | null {
  const counts = new Map<string, number>()
  for (const { e } of photos) {
    const city = str(dataOf(e).city)
    if (city) counts.set(city, (counts.get(city) ?? 0) + 1)
  }
  let best: [string, number] | null = null
  for (const entry of counts) if (!best || entry[1] > best[1]) best = entry
  return best?.[0] ?? null
}

/** Days `from` to `to` (both included, at most 42) for the week and month views, with the equal period before as `previous`. */
export async function buildRange(db: Db, from: string, to: string, now = new Date()): Promise<RangeView> {
  const win = rangeWindow({ from, to })
  const prevWin = rangeWindow(previousRange({ from, to }))
  const dates = Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => addDays(from, i))
  const days: Window[] = dates.map(d => ({ from: startOfLocalDay(d), to: startOfLocalDay(addDays(d, 1)) }))

  const [events, prevEvents, stays, places, doom] = await Promise.all([
    listEvents(db, win).then(mergeWorkouts).then(readingEventsCountedOnce),
    listEvents(db, prevWin).then(mergeWorkouts).then(readingEventsCountedOnce),
    listStayRows(db, win.from, win.to, now),
    listPlaces(db),
    getDoomSettings(db),
  ])

  // Minutes and time ranges per day.
  const minutes = days.map((): Record<string, number> => ({}))
  const ranges = days.map(() => ({ all: [] as Ms[], coding: [] as Ms[], music: [] as Ms[], watching: [] as Ms[], doom: [] as Ms[] }))
  for (const s of slices(events, days, doom.list)) {
    addMinutes(minutes[s.day], s)
    const r = ranges[s.day]
    if (s.lane !== 'calendar') r.all.push([s.start, s.end]) // a calendar entry is a plan, not time recorded
    if (s.lane === 'coding' || s.lane === 'music' || s.lane === 'watching') r[s.lane].push([s.start, s.end])
    if (s.doom) r.doom.push([s.start, s.end])
  }

  // The previous period only needs its totals.
  const previous: Record<string, number> = {}
  for (const s of slices(prevEvents, [prevWin], doom.list)) addMinutes(previous, s)

  // Photos and videos belong to the day they were taken on.
  const photos = events
    .filter(e => e.source === 'immich' && (e.kind === 'photo' || e.kind === 'video') && e.startAt >= win.from && e.startAt < win.to)
    .map(e => ({ e, p: photoOf(e) }))
  const dayPhotos = days.map(() => [] as typeof photos)
  for (const x of photos) dayPhotos[windowAt(days, x.e.startAt.getTime())].push(x)

  // Stays per day (main place) and over the range (places).
  const dayStays = days.map(() => ({ touched: false, ms: new Map<string, { name: string; ms: number }>() }))
  const groups = new Map<string, { name: string; placeId: number | null; isHome: boolean; minutes: number; days: Set<number>; lat: number; lon: number; n: number }>()
  for (const { view } of stays) {
    const start = Date.parse(view.start)
    const end = Date.parse(view.end)
    const key = view.placeId === null ? `name:${view.name}` : `id:${view.placeId}`
    const g = groups.get(key) ?? { name: view.name, placeId: view.placeId, isHome: view.isHome, minutes: 0, days: new Set<number>(), lat: 0, lon: 0, n: 0 }
    g.minutes += view.minutes
    g.lat += view.lat
    g.lon += view.lon
    g.n++
    groups.set(key, g)
    const first = windowAt(days, start)
    for (let i = first; i < days.length && (i === first || days[i].from.getTime() < end); i++) {
      const ms = Math.min(end, days[i].to.getTime()) - Math.max(start, days[i].from.getTime())
      g.days.add(i)
      dayStays[i].touched = true
      if (view.isHome || ms <= 0) continue
      const cur = dayStays[i].ms.get(key) ?? { name: view.name, ms: 0 }
      cur.ms += ms
      dayStays[i].ms.set(key, cur)
    }
  }

  // Away from home: the span between the day's first and last trail point, minus home stays.
  const homeRanges = mergeRanges(stays.filter(s => s.view.isHome).map((s): Ms => [Date.parse(s.view.start), Date.parse(s.view.end)]))
  const trail = new Map<number, Ms>()
  for await (const p of trailPoints(db, win.from, win.to, { raw: true })) {
    const t = p.at.getTime()
    if (t < win.from.getTime() || t >= win.to.getTime()) continue
    const i = windowAt(days, t)
    const span = trail.get(i)
    if (span) { span[0] = Math.min(span[0], t); span[1] = Math.max(span[1], t) } else trail.set(i, [t, t])
  }

  const rangeDays: RangeDay[] = days.map((day, i) => {
    const r = ranges[i]
    const dayFrom = day.from.getTime()
    const awayRanges = trail.has(i) ? subtract(trail.get(i)!, homeRanges) : []
    const home = homeRanges.filter(([s, e]) => e > dayFrom && s < day.to.getTime())
    const byStrip: Record<RangeStripKey, Ms[]> = { coding: r.coding, music: r.music, watching: r.watching, doom: r.doom, home, away: awayRanges }
    const strips: RangeDay['strips'] = {}
    for (const key of STRIP_KEYS) {
      const merged = strip(byStrip[key], dayFrom)
      if (merged.length) strips[key] = merged
    }

    let mainPlace: string | null = null
    if (dayStays[i].touched) {
      let best = 0
      for (const { name, ms } of dayStays[i].ms.values()) if (ms > best) { best = ms; mainPlace = name }
    } else mainPlace = topCity(dayPhotos[i])

    const recordedMs = mergeRanges(r.all).reduce((n, [s, e]) => n + (e - s), 0)
    return {
      date: dates[i],
      minutes: tidy(minutes[i]),
      strips,
      mainPlace,
      photoId: pickPhotoId(dayPhotos[i]),
      photoCount: dayPhotos[i].length,
      recordedMinutes: Math.round(recordedMs / MIN),
    }
  })

  const totals: Record<string, number> = {}
  for (const d of rangeDays) for (const [k, v] of Object.entries(d.minutes)) totals[k] = (totals[k] ?? 0) + v

  const people = new Map<string, number>()
  for (const { p } of photos) for (const id of new Set(p.personIds)) people.set(id, (people.get(id) ?? 0) + 1)
  const picked = pickPhotoIds(photos)

  return {
    from,
    to,
    days: rangeDays,
    totals: tidy(totals),
    previous: tidy(previous),
    places: [...groups.values()].map((g) => {
      const known = g.placeId === null ? null : places.find(p => p.id === g.placeId)
      return {
        name: g.name,
        minutes: g.minutes,
        days: g.days.size,
        lat: known?.lat ?? g.lat / g.n,
        lon: known?.lon ?? g.lon / g.n,
        isHome: g.isHome,
      }
    }).sort((a, b) => b.minutes - a.minutes),
    people: [...people.entries()].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)),
    photoIds: picked,
    videos: videoLengths(photos.filter(x => picked.includes(x.p.id)).map(x => x.p)),
  }
}
