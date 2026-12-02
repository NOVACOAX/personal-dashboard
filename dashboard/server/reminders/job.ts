import { and, eq, gt, gte, inArray, isNull, lt, ne } from 'drizzle-orm'
import type { Db } from '../db/client'
import { habitLog, presence, reminder } from '../db/schema'
import { listHabits } from '../habits/store'
import { defineJob } from '../jobs/runner'
import { appUrls } from '../lib/appUrls'
import { HOME_TZ, localDate } from '../lib/dates'
import { getSetting, setSetting } from '../settings/store'
import { actionUrl } from './actions'
import { type ReminderConfig, reminderConfig } from './config'
import { buildContext, readSentToday } from './context'
import { gate } from './gate'
import type { NtfyAction } from './ntfy'
import { NtfyError } from './ntfy'
import { REMINDER_KINDS, RULES, type Due, type ReminderKind, type RuleContext } from './rules'
import { pickDevice } from './route'
import { sendReminder } from './send'

const MIN = 60_000
const DAY = 24 * 60 * MIN
/** At most one reminder per run, the first of these that's due and passes the gate. */
export const PRIORITY: readonly ReminderKind[] = ['afterBed', 'windDown', 'stopWork', 'walk', 'water', 'doomLimit', 'doom40', 'reading']
const QUIET_PRIORITY: readonly ReminderKind[] = ['doom40', 'reading']
const PRUNED_ON = 'reminders.prunedOn'
const PRUNE_AT_HOUR = 3

/**
 * Outcomes nobody tapped: water `cleared` when a glass was logged after it some other way, walk `cleared` when the
 * sitting spell restarted after it, and anything `ignored` an hour after it was sent.
 */
async function settle(db: Db, ctx: RuleContext): Promise<number> {
  const open = await db.select({ id: reminder.id, kind: reminder.kind, sentAt: reminder.sentAt }).from(reminder)
    .where(and(isNull(reminder.outcome), gte(reminder.sentAt, new Date(ctx.now.getTime() - DAY)), inArray(reminder.kind, REMINDER_KINDS as ReminderKind[])))
  if (!open.length) return 0
  const water = (await listHabits(db)).find(h => h.key === 'water')
  let n = 0
  for (const r of open) {
    let outcome: 'cleared' | 'ignored' | null = null
    if (r.kind === 'water' && water) {
      const [glass] = await db.select({ id: habitLog.id }).from(habitLog)
        .where(and(eq(habitLog.habitId, water.id), isNull(habitLog.undoneAt), gt(habitLog.at, r.sentAt), ne(habitLog.clientId, `reminder:${r.id}`))).limit(1)
      if (glass) outcome = 'cleared'
    }
    if (!outcome && r.kind === 'walk' && ctx.sitting && ctx.sitting.since > r.sentAt) outcome = 'cleared'
    if (!outcome && ctx.now.getTime() - r.sentAt.getTime() >= 60 * MIN) outcome = 'ignored'
    if (!outcome) continue
    const done = await db.update(reminder).set({ outcome, outcomeAt: ctx.now }).where(and(eq(reminder.id, r.id), isNull(reminder.outcome))).returning({ id: reminder.id })
    n += done.length
  }
  return n
}

function buttons(due: Due, cfg: ReminderConfig, id: number): NtfyAction[] {
  const base = appUrls()[0]!.replace(/\/+$/, '')
  return due.buttons.map(b => ({
    action: 'http' as const, method: 'POST' as const, clear: true,
    label: b === 'glass' ? '+1 glass' : `Snooze ${due.snoozeMin ?? 30} min`,
    url: actionUrl(base, cfg.key, id, b),
  }))
}

/** Once a day, from 03:00: presence older than 2 days, reminders older than a year. */
async function prune(db: Db, now: Date): Promise<boolean> {
  const today = localDate(now)
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: HOME_TZ, hour: '2-digit', hourCycle: 'h23' }).format(now))
  if (hour < PRUNE_AT_HOUR || (await getSetting<string>(db, PRUNED_ON)) === today) return false
  await db.delete(presence).where(lt(presence.at, new Date(now.getTime() - 2 * DAY)))
  await db.delete(reminder).where(lt(reminder.sentAt, new Date(now.getTime() - 365 * DAY)))
  await setSetting(db, PRUNED_ON, today)
  return true
}

/**
 * Every minute: settle outcomes, work out which reminders are due, hold the ones the general rules say wait, and send
 * at most one, to the one device in use (spec §5–§7). Never throws for ntfy being down: the row is marked failed.
 */
export const remindersJob = defineJob({
  name: 'reminders',
  cron: '* * * * *',
  async run({ db, now: clock }) {
    const cfg = reminderConfig()
    if (!cfg) return { notSetUp: true }
    const now = clock()
    const stats: Record<string, unknown> = {}
    if (await prune(db, now)) stats.pruned = true

    const { ctx, devices, last, macListening } = await buildContext(db, now)
    const settled = await settle(db, ctx)
    if (settled) {
      stats.settled = settled
      ctx.sentToday = await readSentToday(db, ctx.dayStart)
    }

    const due = RULES.map(r => r(ctx)).filter((d): d is Due => d !== null)
    if (!due.length) return stats
    stats.due = due.map(d => d.kind)
    const held: Record<string, string> = {}
    const passing = due.filter((d) => {
      const g = gate(d, ctx)
      if (!g.send) held[d.kind] = g.reason
      return g.send
    }).sort((a, b) => PRIORITY.indexOf(a.kind) - PRIORITY.indexOf(b.kind))

    const next = passing[0]
    if (next) {
      const device = pickDevice(last, devices, now, macListening)
      if (!device) held[next.kind] = 'no device'
      else {
        stats.sent = next.kind
        stats.device = device.kind
        try {
          await sendReminder(db, cfg, {
            kind: next.kind, deviceTokenId: device.deviceTokenId, topic: device.topic!, title: next.title, message: next.message,
            priority: QUIET_PRIORITY.includes(next.kind) ? 2 : 3, sentAt: now,
            data: { ...next.data, ...(next.snoozeMin ? { snoozeMin: next.snoozeMin } : {}) },
            actions: id => buttons(next, cfg, id),
          })
        } catch (e) {
          if (!(e instanceof NtfyError)) throw e
          stats.failed = e.message
        }
      }
    }
    if (Object.keys(held).length) stats.held = held
    return stats
  },
})

