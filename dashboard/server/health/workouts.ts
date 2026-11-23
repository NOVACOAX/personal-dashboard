import type { EventRow } from '../events/store'

const isOg = (e: EventRow) => e.source === 'opengym' && e.kind === 'workout'
const isHealth = (e: EventRow) => e.source === 'health' && e.kind === 'workout'
const endOf = (e: EventRow) => (e.endAt ?? e.startAt).getTime()

/** How much of the shorter of two workouts the other one covers (0–1). */
function overlapShare(a: EventRow, b: EventRow): number {
  const shorter = Math.min(endOf(a) - a.startAt.getTime(), endOf(b) - b.startAt.getTime())
  if (shorter <= 0) return 0
  const both = Math.min(endOf(a), endOf(b)) - Math.max(a.startAt.getTime(), b.startAt.getTime())
  return Math.max(0, both) / shorter
}

/**
 * A watch workout (from the phone's health store) that covers at least half of an openGym workout, or the other way
 * round, is the same session: it is dropped, and its heart rate and energy are added to a copy of the openGym event
 * as `watchAvgHr` / `watchKcal` (openGym's name and sets win, spec §7.3). The input is never changed; every other
 * event passes through as it was.
 */
export function mergeWorkouts(events: EventRow[]): EventRow[] {
  const og = events.filter(isOg)
  if (!og.length || !events.some(isHealth)) return events
  const extra = new Map<EventRow, Record<string, unknown>>()
  const dropped = new Set<EventRow>()
  for (const h of events.filter(isHealth)) {
    const best = og.map(o => ({ o, share: overlapShare(o, h) })).filter(x => x.share >= 0.5).sort((a, b) => b.share - a.share)[0]
    if (!best) continue
    dropped.add(h)
    const d = h.data as Record<string, unknown>
    const add = extra.get(best.o) ?? {}
    if (typeof d.avgHr === 'number') add.watchAvgHr = d.avgHr
    if (typeof d.kcal === 'number') add.watchKcal = d.kcal
    extra.set(best.o, add)
  }
  return events.filter(e => !dropped.has(e)).map(e => (extra.has(e) ? { ...e, data: { ...(e.data as Record<string, unknown>), ...extra.get(e) } } : e))
}
