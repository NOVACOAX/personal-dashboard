import type { Db } from '../db/client'
import { loadAppNames } from '../settings/appNames'
import { type EventRow, listEvents } from '../events/store'
import { mergeWorkouts } from '../health/workouts'
import { listStayRows } from '../places/store'
import type { Block, DayView, FeedItem, Lane, LaneKey, Pin, EventRef, StayView } from '../../shared/types/insights'
import { type DoomEntry, doomLabel, getDoomSettings } from './doom'
import { LANE_LABELS, LANE_ORDER, PIN_LANES, laneOf } from './lanes'
import { excludedItemIds, isExcluded } from '../sources/jellyfin/excluded'
import { clusterPhotos, photoOf, videoLengths } from './photos'
import { dayWindow } from './window'
import { liveEvents } from './live'
import { readingEventsCountedOnce } from './readingOverlap'
import { moodLabel } from '../sources/chirp/entry'

const MIN = 60_000
const MERGE_GAP_MS = 5 * MIN
const PHOTO_GAP_MS = 10 * MIN
const DOOM_LANES: ReadonlySet<LaneKey> = new Set<LaneKey>(['mac', 'iphone', 'android', 'web'])

/** An event clipped to the day. */
export type Item = { e: EventRow; start: Date; end: Date; min: number }
type Group = { items: Item[]; start: Date; end: Date }

const round1 = (n: number) => Math.round(n * 10) / 10
const iso = (d: Date) => d.toISOString()
const ref = (e: EventRow): EventRef => ({ source: e.source, id: e.id })
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const dataOf = (e: EventRow) => e.data as Record<string, unknown>

export function clip(e: EventRow, from: Date, to: Date): Item {
  const start = new Date(Math.max(e.startAt.getTime(), from.getTime()))
  const end = new Date(Math.min((e.endAt ?? e.startAt).getTime(), to.getTime()))
  const min = Math.max(0, (end.getTime() - start.getTime()) / MIN)
  return { e, start, end: end < start ? start : end, min }
}

/** Items whose gap to the previous group is at most `gapMs` share a group. */
function mergeItems(items: Item[], gapMs: number): Group[] {
  const groups: Group[] = []
  for (const it of [...items].sort((a, b) => a.start.getTime() - b.start.getTime())) {
    const last = groups[groups.length - 1]
    if (last && it.start.getTime() - last.end.getTime() <= gapMs) {
      last.items.push(it)
      if (it.end > last.end) last.end = it.end
    } else groups.push({ items: [it], start: it.start, end: it.end })
  }
  return groups
}

/** Keys by total minutes, biggest first (ties keep first-seen order). */
function rankBy(items: Item[], keyOf: (it: Item) => string): string[] {
  const totals = new Map<string, number>()
  for (const it of items) totals.set(keyOf(it), (totals.get(keyOf(it)) ?? 0) + it.min)
  return [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k)
}

function topArtists(items: Item[]): string[] {
  const counts = new Map<string, number>()
  for (const it of items) {
    const artists = dataOf(it.e).artists
    if (!Array.isArray(artists)) continue
    for (const a of artists) {
      const name = str((a as { name?: unknown })?.name)
      if (name) counts.set(name, (counts.get(name) ?? 0) + 1)
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([n]) => n)
}

function watchLabel(e: EventRow): string {
  const d = dataOf(e)
  const series = str(d.series)
  const name = str(d.name) ?? 'Unknown'
  if (!series) return name
  const season = typeof d.season === 'number' ? `S${d.season}` : ''
  const episode = typeof d.episode === 'number' ? `E${d.episode}` : ''
  return season || episode ? `${series} ${season}${episode}` : `${series}: ${name}`
}

type LabelCtx = { appNames: Record<string, string | null> }

/** Label and detail for a merged block. Calendar blocks are never merged, so each is a group of one. */
function describe(lane: LaneKey, items: Item[], ctx: LabelCtx): { label: string; detail?: string } {
  const withOthers = (keyOf: (it: Item) => string) => {
    const [label, ...others] = rankBy(items, keyOf)
    return { label, detail: others.length ? others.join(', ') : undefined }
  }
  switch (lane) {
    case 'calendar': {
      const d = dataOf(items[0].e)
      return { label: str(d.title) ?? '(no title)', detail: str(d.location) ?? undefined }
    }
    case 'coding': return withOthers(it => str(dataOf(it.e).project) ?? 'Unknown project')
    case 'music': {
      const artists = topArtists(items)
      return { label: plural(items.length, 'song'), detail: artists.length ? artists.join(', ') : undefined }
    }
    case 'watching': return withOthers(it => watchLabel(it.e))
    case 'reading': return withOthers(it => str(dataOf(it.e).seriesName) ?? 'Reading')
    case 'workout': return withOthers(it => str(dataOf(it.e).name) ?? str(dataOf(it.e).title) ?? str(dataOf(it.e).type) ?? 'Workout')
    case 'mac':
    case 'iphone':
    case 'android': return withOthers((it) => {
      const id = str(dataOf(it.e).bundleId) ?? 'unknown'
      return ctx.appNames[id] || id
    })
    case 'web': return withOthers(it => str(dataOf(it.e).domain) ?? 'unknown')
    default: return withOthers(it => it.e.kind)
  }
}

function toBlock(lane: LaneKey, g: Group, ctx: LabelCtx, doomList: DoomEntry[]): Block & { minutes: number } {
  const minutes = round1(g.items.reduce((n, it) => n + it.min, 0))
  const { label, detail } = describe(lane, g.items, ctx)
  const block: Block & { minutes: number } = { start: iso(g.start), end: iso(g.end), label, refs: g.items.map(it => ref(it.e)), minutes }
  if (detail) block.detail = detail
  if (DOOM_LANES.has(lane)) {
    const total = g.items.reduce((n, it) => n + it.min, 0)
    const doom = g.items.reduce((n, it) => n + (doomLabel(it.e, doomList) ? it.min : 0), 0)
    block.doom = doom > 0 && doom >= total / 2
  }
  return block
}

type PhotoPin = Pin & { photoIds: string[]; personIds: string[]; cities: string[] }

function photoPins(events: EventRow[]): PhotoPin[] {
  const pins: PhotoPin[] = []
  let lastAt = 0
  for (const e of [...events].sort((a, b) => a.startAt.getTime() - b.startAt.getTime())) {
    const d = dataOf(e)
    const pin = pins[pins.length - 1]
    if (pin && e.startAt.getTime() - lastAt <= PHOTO_GAP_MS) {
      pin.refs.push(ref(e))
      pin.photoIds.push(str(d.assetId) ?? e.externalId)
      pin.label = plural(pin.refs.length, 'photo')
      Object.assign(pin, mergeMeta(pin, d))
    } else {
      pins.push({ at: iso(e.startAt), label: '1 photo', refs: [ref(e)], photoIds: [str(d.assetId) ?? e.externalId], ...mergeMeta({ personIds: [], cities: [] }, d) })
    }
    lastAt = e.startAt.getTime()
  }
  return pins
}

function mergeMeta(into: { personIds: string[]; cities: string[] }, d: Record<string, unknown>) {
  const people = Array.isArray(d.personIds) ? d.personIds.filter((p): p is string => typeof p === 'string') : []
  const city = str(d.city)
  return {
    personIds: [...new Set([...into.personIds, ...people])],
    cities: city && !into.cities.includes(city) ? [...into.cities, city] : into.cities,
  }
}

/** A journal entry: its first line, its mood, and whether the dashboard made it from a book note or highlight. */
function journalPin(e: EventRow): Pin {
  const d = dataOf(e)
  const mood = moodLabel(typeof d.mood === 'number' ? d.mood : null)
  return { at: iso(e.startAt), label: str(d.firstLine) || 'No text', ...(mood ? { detail: mood } : {}), ...(d.fromDashboard === true ? { book: true } : {}), refs: [ref(e)] }
}

function weighInPin(e: EventRow): Pin {
  const d = dataOf(e)
  return { at: iso(e.startAt), label: `${d.weight} ${str(d.unit) ?? 'kg'}`, refs: [ref(e)] }
}

/** Arrival and departure only when the real start / end fall inside the day: an overnight stay has neither at midnight. */
function stayFeed(s: StayView, e: EventRow, from: Date, to: Date): FeedItem[] {
  const items: FeedItem[] = []
  if (e.startAt >= from) items.push({ at: s.start, lane: 'place', title: `Arrived at ${s.name}`, sub: s.running ? 'Still here' : plural(s.minutes, 'min'), minutes: s.minutes, refs: [ref(e)] })
  if (!s.running && e.endAt !== null && e.endAt <= to) items.push({ at: s.end, lane: 'place', title: `Left ${s.name}`, sub: '', minutes: null, refs: [ref(e)] })
  return items
}

export async function buildDay(db: Db, date: string, now = new Date()): Promise<DayView> {
  const { from, to } = dayWindow(date)
  const [all, stays, doom, appNames, excluded] = await Promise.all([
    listEvents(db, { from, to }),
    listStayRows(db, from, to, now),
    getDoomSettings(db),
    loadAppNames(db),
    excludedItemIds(db),
  ])
  // Trailers (Jellyfin's Trailers library) are left out everywhere.
  // A watch workout that is also an openGym workout is shown once (spec §7.3).
  // Hearth's reading counts only where Kavita has no session of the same book (build 5).
  const events = readingEventsCountedOnce(mergeWorkouts(all.filter(e => !(e.source === 'jellyfin' && e.kind === 'watch' && isExcluded(excluded, (e.data as Record<string, unknown>).itemId)))))
  const ctx: LabelCtx = { appNames: appNames ?? {} }
  // Today: what's playing now, before its source saves it.
  if (now >= from && now < to) events.push(...await liveEvents(db, now, events))

  const byLane = new Map<LaneKey, EventRow[]>()
  for (const e of events) {
    // Stays have their own row (listStayRows), not a lane.
    if (e.source === 'owntracks' && e.kind === 'stay') continue
    const key = laneOf(e)
    if (!key) continue
    // A pin belongs to the day it happened on, even if a video runs past midnight.
    if (PIN_LANES.has(key) && e.startAt < from) continue
    byLane.set(key, [...(byLane.get(key) ?? []), e])
  }

  const feed: FeedItem[] = []
  const lanes: Lane[] = LANE_ORDER.map((key) => {
    const rows = byLane.get(key) ?? []
    const lane: Lane = { key, label: LANE_LABELS[key], minutes: 0, count: rows.length, blocks: [], pins: [] }
    if (key === 'photos') {
      for (const { photoIds, personIds, cities, ...pin } of photoPins(rows)) {
        lane.pins.push(pin)
        feed.push({ at: pin.at, lane: key, title: pin.label, sub: cities.join(', '), minutes: null, photoIds, personIds, refs: pin.refs })
      }
    } else if (key === 'journal') {
      for (const e of rows) {
        const pin = journalPin(e)
        lane.pins.push(pin)
        feed.push({ at: pin.at, lane: key, title: pin.label, sub: [pin.book ? 'From a book' : 'Journal', pin.detail].filter(Boolean).join(' · '), minutes: null, refs: pin.refs })
      }
    } else if (key === 'weighin') {
      for (const e of rows) {
        const pin = weighInPin(e)
        lane.pins.push(pin)
        feed.push({ at: pin.at, lane: key, title: pin.label, sub: 'Weigh-in', minutes: null, refs: pin.refs })
      }
    } else {
      const items = rows.map(e => clip(e, from, to))
      lane.minutes = round1(items.reduce((n, it) => n + it.min, 0))
      // Calendar events can touch or overlap legitimately, so each stays its own block.
      const groups = key === 'calendar' ? items.map(it => ({ items: [it], start: it.start, end: it.end })) : mergeItems(items, MERGE_GAP_MS)
      for (const g of groups) {
        const { minutes, ...block } = toBlock(key, g, ctx, doom.list)
        lane.blocks.push(block)
        feed.push({ at: block.start, lane: key, title: block.label, sub: block.detail ?? '', minutes, refs: block.refs })
      }
    }
    return lane
  })

  const listed = events.filter(e => e.source === 'immich' && (e.kind === 'photo' || e.kind === 'video') && e.startAt >= from && e.startAt < to).map(photoOf)
  const photos = { ...clusterPhotos(listed, stays.map(s => s.view)), videos: videoLengths(listed) }

  for (const { view, event } of stays) feed.push(...stayFeed(view, event, from, to))
  feed.sort((a, b) => a.at.localeCompare(b.at))

  return { date, lanes, stays: stays.map(s => s.view), feed, photos }
}
