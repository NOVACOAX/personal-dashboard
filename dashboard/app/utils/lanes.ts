import type { DayView, LaneKey } from '../../shared/types/insights'

/** `pin` is what the entry is, not how long it is: a pin is a point in time (a photo, a weigh-in), a block has a duration. */
/** `eventId`: a calendar block's event row, for "Quiet during this" in the detail panel. */
export type LaneBlock = { start: number; end: number; label: string; detail?: string; doom: boolean; pin: boolean; stayId?: number; eventId?: number; book?: boolean }
export type LaneRow = { key: LaneKey | 'places'; label: string; color: string; blocks: LaneBlock[] }

/** Which entry of which row was picked: the row's key and the entry's place in it (rows are sorted by start). */
export type LaneSelect = { lane: LaneKey | 'places'; index: number }

export const DOOM_COLOR = 'var(--c-doom)'

const LANE_COLORS: Record<LaneKey, string> = {
  calendar: 'var(--c-cal)',
  coding: 'var(--c-coding)',
  music: 'var(--c-music)',
  watching: 'var(--c-watch)',
  reading: 'var(--c-read)',
  workout: 'var(--c-workout)',
  weighin: 'var(--c-workout)',
  mac: 'var(--c-screen)',
  iphone: 'var(--c-screen)',
  android: 'var(--c-screen)',
  web: 'var(--c-web)',
  photos: 'var(--c-photo)',
  journal: 'var(--c-journal)',
}

export const LANE_LABELS: Record<LaneKey | 'place', string> = {
  calendar: 'Calendar', coding: 'Coding', music: 'Music', watching: 'Watching', reading: 'Reading', workout: 'Workouts',
  mac: 'Mac', iphone: 'iPhone', android: 'Android', web: 'Websites', photos: 'Photos', journal: 'Journal', weighin: 'Weigh-in', place: 'Places',
}

/** The source colour of a lane (feed items from stays use the place colour). */
export const laneColor = (lane: LaneKey | 'place'): string => (lane === 'place' ? 'var(--c-place)' : LANE_COLORS[lane])

/** Lane order on the Today page; the stays row ("Places") is drawn first by DayLanes. */
export const TODAY_LANE_ORDER: LaneKey[] = ['calendar', 'coding', 'music', 'watching', 'reading', 'workout', 'mac', 'iphone', 'android', 'web', 'photos', 'journal', 'weighin']

// Day boundaries are Nairobi time, whatever zone the browser is in.
const parts = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

/** Minutes since local midnight of `date`, clipped to 0–1440 (an instant on another day is that day's edge). */
export function minuteOfDay(iso: string, date: string): number {
  const p = Object.fromEntries(parts.formatToParts(new Date(iso)).map(x => [x.type, x.value]))
  const day = `${p.year}-${p.month}-${p.day}`
  if (day < date) return 0
  if (day > date) return 1440
  return Math.min(1440, Math.max(0, Number(p.hour) * 60 + Number(p.minute)))
}

/** The colour a block is drawn in: doom blocks are red whatever lane they sit in. */
export const blockColor = (row: LaneRow, block: LaneBlock): string => (block.doom ? DOOM_COLOR : row.color)

/** A real block always spans at least one minute, so one that rounds to a single minute still draws and keeps a duration. */
function blockSpan(startIso: string, endIso: string, date: string): [number, number] {
  const start = minuteOfDay(startIso, date)
  const end = minuteOfDay(endIso, date)
  if (end > start) return [start, end]
  return start >= 1440 ? [1439, 1440] : [start, start + 1]
}

/**
 * One row per lane that has anything, in `order`. Pins (photos, weigh-ins) become zero-length entries
 * (start === end, `pin: true`) labelled with the pin. Times are minutes since local midnight.
 */
export function laneRows(day: DayView, order: LaneKey[]): LaneRow[] {
  const rows: LaneRow[] = []
  for (const key of order) {
    const lane = day.lanes.find(l => l.key === key)
    if (!lane || (!lane.blocks.length && !lane.pins.length)) continue
    const blocks: LaneBlock[] = [
      ...lane.blocks.map((b): LaneBlock => {
        const [start, end] = blockSpan(b.start, b.end, day.date)
        return { start, end, label: b.label, ...(b.detail ? { detail: b.detail } : {}), doom: !!b.doom, pin: false, ...(key === 'calendar' && b.refs?.[0] ? { eventId: b.refs[0].id } : {}) }
      }),
      ...lane.pins.map((p): LaneBlock => {
        const at = minuteOfDay(p.at, day.date)
        return { start: at, end: at, label: p.label, ...(p.detail ? { detail: p.detail } : {}), ...(p.book ? { book: true } : {}), doom: false, pin: true }
      }),
    ].sort((a, b) => a.start - b.start)
    rows.push({ key, label: lane.label, color: LANE_COLORS[key], blocks })
  }
  return rows
}
