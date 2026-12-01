import { addDays, fromLocal } from '../lib/dates'
import type { ReminderSettings, Weekday } from './settings'

/** One night's plan, as instants. `early`: the next day's first event, when it moved the night earlier. */
export interface NightPlan {
  evening: string
  bed: Date
  wake: Date
  stopWork: Date
  windDown: Date
  afterBed: Date
  early: { start: Date, title: string } | null
}

const MIN = 60_000
const at = (date: string, hhmm: string) => fromLocal(`${date}T${hhmm}:00`)
/** 1 = Monday … 7 = Sunday, for a YYYY-MM-DD date. */
export const weekdayOf = (date: string): Weekday => (((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1) as Weekday
/** Bed and stop work: 12:00–23:59 on the evening's date, 00:00–11:59 on the next. */
const onEvening = (evening: string, hhmm: string) => at(hhmm >= '12:00' ? evening : addDays(evening, 1), hhmm)

/**
 * The night that starts on `evening` (YYYY-MM-DD), from its weekday's settings. An early start moves it (spec §5.8):
 * when the next day's first event, less the lead time, comes before the normal wake, wake becomes event − lead, and
 * bed, stop work, wind-down and after-bed move earlier by (normal wake − event start). Nothing ever moves later.
 */
export function nightPlan(s: ReminderSettings, evening: string, firstEventNextDay: { start: Date, title: string } | null): NightPlan {
  const n = s.nights[weekdayOf(evening)]
  let bed = onEvening(evening, n.bed)
  let stopWork = onEvening(evening, n.stopWork)
  let wake = at(addDays(evening, 1), n.wake)
  let early: NightPlan['early'] = null
  const ev = firstEventNextDay
  if (ev && ev.start.getTime() - s.earlyStartLeadMin * MIN < wake.getTime()) {
    const shift = Math.max(0, wake.getTime() - ev.start.getTime())
    bed = new Date(bed.getTime() - shift)
    stopWork = new Date(stopWork.getTime() - shift)
    wake = new Date(ev.start.getTime() - s.earlyStartLeadMin * MIN)
    early = ev
  }
  return {
    evening, bed, wake, stopWork, early,
    windDown: new Date(bed.getTime() - s.sleep.windDownMin * MIN),
    afterBed: new Date(bed.getTime() + s.sleep.afterBedMin * MIN),
  }
}

/** The current night: the first plan whose wake is still ahead (from mid-evening until wake, and the day before it). */
export function nightAt(plans: NightPlan[], now: Date): NightPlan {
  const sorted = [...plans].sort((a, b) => a.wake.getTime() - b.wake.getTime())
  return sorted.find(p => now < p.wake) ?? sorted[sorted.length - 1]!
}

/** Quiet hours: bed ≤ now < wake. */
export const inQuietHours = (plan: NightPlan, now: Date): boolean => plan.bed <= now && now < plan.wake
