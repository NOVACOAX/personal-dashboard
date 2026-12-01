import { inQuietHours } from './night'
import type { Due, ReminderKind, RuleContext } from './rules'
import type { ReminderSettings } from './settings'

const MIN = 60_000
const SWITCH: Record<ReminderKind, keyof ReminderSettings> = {
  water: 'water', walk: 'walk', doom40: 'doom', doomLimit: 'doom', reading: 'reading', stopWork: 'stopWork', windDown: 'sleep', afterBed: 'sleep',
}
/** These wait during an event marked "Quiet during this" and go out after it (spec §5.8). */
const WAITS_FOR_EVENT: readonly ReminderKind[] = ['water', 'walk', 'doom40', 'doomLimit']
/** Its own rule spaces it (one follow-up 30 min later, spec §5.5), so the once-an-hour limit doesn't apply. */
const RETRY_FAILED_MIN = 10
const OWN_SPACING: readonly ReminderKind[] = ['stopWork']

/**
 * The rules for all reminders (spec §5.7), applied to one due reminder. The reason is returned so the job's stats
 * say why something was held.
 */
export function gate(due: Due, c: RuleContext): { send: true } | { send: false, reason: string } {
  const no = (reason: string) => ({ send: false as const, reason })
  if (c.paused) return no('paused')
  if (!(c.settings[SWITCH[due.kind]] as { on: boolean }).on) return no('off')
  if (inQuietHours(c.night, c.now) && due.kind !== 'afterBed') return no('quiet hours')
  if (c.quietEventNow && WAITS_FOR_EVENT.includes(due.kind)) return no('quiet event')

  const mine = c.sentToday.filter(s => s.kind === due.kind).sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime())
  const newest = mine[mine.length - 1]
  if (!newest) return { send: true }
  if (newest.snoozeUntil && newest.snoozeUntil > c.now) return no('snoozed')
  // A snooze ends when it said it would, not an hour after the reminder.
  if (newest.outcome === 'snoozed') return { send: true }
  const since = c.now.getTime() - newest.sentAt.getTime()
  // A failed send (ntfy down) never reached the owner: try again after a short wait.
  if (newest.outcome === 'failed') return since < RETRY_FAILED_MIN * MIN ? no('retry wait') : { send: true }
  if (OWN_SPACING.includes(due.kind)) return { send: true }
  if (since < 60 * MIN) return no('once an hour')
  // Back-off: n ignored in a row (newest first) → wait 60 × n min, at most 3 h. A second ignored water waits 2 h.
  let n = 0
  for (let i = mine.length - 1; i >= 0 && mine[i]!.outcome === 'ignored'; i--) n++
  if (since < Math.min(60 * Math.max(1, n), 180) * MIN) return no('backing off')
  return { send: true }
}
