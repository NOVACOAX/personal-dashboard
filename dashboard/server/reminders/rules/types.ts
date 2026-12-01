import type { NightPlan } from '../night'
import type { sittingSpell } from '../presence'
import type { ReminderSettings } from '../settings'

export type ReminderKind = 'water' | 'walk' | 'doom40' | 'doomLimit' | 'reading' | 'stopWork' | 'windDown' | 'afterBed'
export const REMINDER_KINDS: readonly ReminderKind[] = ['water', 'walk', 'doom40', 'doomLimit', 'reading', 'stopWork', 'windDown', 'afterBed']

export interface SentReminder { kind: ReminderKind, sentAt: Date, outcome: string | null, snoozeUntil: Date | null }

/** Everything a rule needs, read once per run (context.ts). Rules and the gate are pure functions of it. */
export interface RuleContext {
  now: Date
  settings: ReminderSettings
  /** nightAt(...) for now: tonight's plan, or the night now is in. */
  night: NightPlan
  /** When today began: the wake of the night before `night`. Water's pace and "today" start here. */
  dayStart: Date
  /** goal = the water goal in ml / one glass in ml, rounded. `lastAt`: today's last glass. */
  water: { glasses: number, goal: number, lastAt: Date | null }
  sitting: ReturnType<typeof sittingSpell>
  /** Today, as the Doom-scrolling habit counts it. */
  doom: { minutes: number, limitMin: number }
  /** `now`: a Kavita/Hearth reading event ended ≤ 10 min ago, or the book timer is running and not paused. */
  reading: { minutes: number, goalMin: number, now: boolean }
  /** The newest end of a WakaTime coding event. */
  codingLastAt: Date | null
  anyUseWithin5Min: boolean
  /** Reminders sent since `dayStart`, oldest first. */
  sentToday: SentReminder[]
  quietEventNow: { title: string, end: Date } | null
  paused: boolean
}

export interface Due {
  kind: ReminderKind
  title: string
  message: string
  buttons: ('glass' | 'snooze')[]
  snoozeMin?: number
  /** The numbers in the text, stored with the reminder. */
  data: Record<string, unknown>
}
export type Rule = (c: RuleContext) => Due | null
