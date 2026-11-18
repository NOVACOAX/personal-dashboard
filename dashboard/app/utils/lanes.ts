import type { DayView, LaneKey } from '../../shared/types/insights'

export type LaneBlock = { start: number; end: number; label: string; detail?: string; doom: boolean }
export type LaneRow = { label: string; color: string; blocks: LaneBlock[] }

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
  web: 'var(--c-web)',
  photos: 'var(--c-photo)',
}

/** Lane order on the Today page; the stays row ("Places") is drawn first by DayLanes. */
export const TODAY_LANE_ORDER: LaneKey[] = ['calendar', 'coding', 'music', 'watching', 'reading', 'workout', 'mac', 'iphone', 'web', 'photos', 'weighin']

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

/**
 * One row per lane that has anything, in `order`. Pins (photos, weigh-ins) become zero-length blocks
 * (start === end) labelled with the pin. Times are minutes since local midnight.
 */
export function laneRows(day: DayView, order: LaneKey[]): LaneRow[] {
  const rows: LaneRow[] = []
  for (const key of order) {
    const lane = day.lanes.find(l => l.key === key)
    if (!lane || (!lane.blocks.length && !lane.pins.length)) continue
    const blocks: LaneBlock[] = [
      ...lane.blocks.map((b): LaneBlock => ({
        start: minuteOfDay(b.start, day.date),
        end: minuteOfDay(b.end, day.date),
        label: b.label,
        ...(b.detail ? { detail: b.detail } : {}),
        doom: !!b.doom,
      })),
      ...lane.pins.map((p): LaneBlock => {
        const at = minuteOfDay(p.at, day.date)
        return { start: at, end: at, label: p.label, doom: false }
      }),
    ].sort((a, b) => a.start - b.start)
    rows.push({ label: lane.label, color: LANE_COLORS[key], blocks })
  }
  return rows
}
