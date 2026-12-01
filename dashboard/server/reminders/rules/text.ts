import { HOME_TZ } from '../../lib/dates'
import type { ReminderKind, RuleContext, SentReminder } from './types'

/** A duration in plain words: 45 → '45 min', 120 → '2 h', 90 → '1 h 30 min'. */
export function ago(min: number): string {
  const total = Math.max(0, Math.round(min))
  const h = Math.floor(total / 60)
  const m = total % 60
  if (!h) return `${m} min`
  return m ? `${h} h ${m} min` : `${h} h`
}

const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: HOME_TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
/** 'HH:MM' in Nairobi time. */
export const clock = (d: Date): string => fmt.format(d)

export const MIN = 60_000
export const minutesSince = (from: Date, now: Date) => (now.getTime() - from.getTime()) / MIN
/** The reminders of a kind sent today. A failed send didn't reach the owner, so it doesn't use up a once-a-day reminder. */
export const sentOf = (c: RuleContext, kind: ReminderKind): SentReminder[] => c.sentToday.filter(s => s.kind === kind && s.outcome !== 'failed')
