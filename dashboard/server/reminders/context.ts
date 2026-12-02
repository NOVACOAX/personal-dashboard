import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { habitLog, reminder } from '../db/schema'
import { type EventRow, listEvents } from '../events/store'
import { goalOn, ensureBuiltins, glassMl, listHabits } from '../habits/store'
import { dayValues } from '../habits/values'
import { laneOf, onTv, tvAppOf } from '../insights/lanes'
import { tvAppsFrom } from '../insights/tvTime'
import { addDays, fromLocal, localDate, startOfLocalDay } from '../lib/dates'
import { queryRows } from '../lib/sql'
import type { JellyfinNow } from '../sources/jellyfin/now'
import { getAppDevices } from '../settings/appDevices'
import { getSetting } from '../settings/store'
import type { Timer } from '../books/timer'
import { qualifies, quietKeys, quietScope } from './calendar'
import { type ReminderDevice, listReminderDevices } from './devices'
import { type NightPlan, nightAt, nightPlan } from './night'
import { type Kind, MOVE_M, type Signals, type Span, lastUse, macListeningNow, macVideoNow, presenceSpans, sittingSpell } from './presence'
import { REMINDER_KINDS, type ReminderKind, type RuleContext, type SentReminder } from './rules'
import { type ReminderSettings, getReminderSettings, pausedToday } from './settings'

const MIN = 60_000
const HOUR = 60 * MIN
const LOOKBACK = 6 * HOUR
/** An early start is the first event of the next day from this local time on (an event after midnight isn't one). */
const EARLY_FROM = '04:00'
const READING_NOW = 10 * MIN
/**
 * A phone's health store can receive a walk's steps a few minutes late, so an upload says nothing certain about its
 * last minutes: steps count as known until this long before the upload.
 */
const HEALTH_LAG = 5 * MIN

// ---- the night and the calendar ----

const firstEventOn = (events: EventRow[], date: string): { start: Date, title: string } | null => {
  const from = fromLocal(`${date}T${EARLY_FROM}:00`)
  const to = startOfLocalDay(addDays(date, 1))
  const e = events.find(x => x.startAt >= from && x.startAt < to)
  return e ? { start: e.startAt, title: typeof e.data.title === 'string' ? e.data.title : '(no title)' } : null
}

/** The night now is in (or the coming one), when today began, and the quiet event now, if any. */
export async function nightContext(db: Db, now: Date, s: ReminderSettings): Promise<{ night: NightPlan, dayStart: Date, quietEventNow: RuleContext['quietEventNow'] }> {
  const today = localDate(now)
  const events = (await listEvents(db, { from: startOfLocalDay(addDays(today, -2)), to: startOfLocalDay(addDays(today, 2)), sources: ['calendar'] }))
    .filter(qualifies)
  const evenings = [-3, -2, -1, 0].map(n => addDays(today, n))
  const plans = evenings.map(e => nightPlan(s, e, firstEventOn(events, addDays(e, 1))))
  const night = nightAt(plans.slice(1), now)
  const before = plans[plans.indexOf(night) - 1]!
  const keys = await quietKeys(db)
  const quiet = events.find(e => e.startAt <= now && e.endAt && now < e.endAt && quietScope(e, keys))
  return {
    night, dayStart: before.wake,
    quietEventNow: quiet ? { title: typeof quiet.data.title === 'string' ? quiet.data.title : '(no title)', end: quiet.endAt! } : null,
  }
}

// ---- signals ----

const rad = (d: number) => (d * Math.PI) / 180
function metres(a: { lat: number, lon: number }, b: { lat: number, lon: number }): number {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h))
}

const PLATFORM_KIND: Record<string, Kind> = { macos: 'mac', ios: 'iphone', android: 'android' }
const HEALTH_KIND: Record<string, 'iphone' | 'android'> = { ios: 'iphone', android: 'android' }

/** Screen time, the TV, Jellyfin and presence pings as in-use spans; steps, health uploads and OwnTracks moves. */
export async function readSignals(db: Db, now: Date): Promise<Signals> {
  const from = new Date(now.getTime() - LOOKBACK)
  const [events, appsFrom, pings, jfNow, appDevices, macVideo, stepRows] = await Promise.all([
    listEvents(db, { from, to: new Date(now.getTime() + 1), sources: ['screentime', 'jellyfin', 'owntracks'] }),
    tvAppsFrom(db),
    presenceSpans(db, from, now),
    getSetting<JellyfinNow>(db, 'jellyfin.now'),
    getAppDevices(db),
    macVideoNow(db, now),
    queryRows<{ at: string | Date, steps: number }>(db, sql`
      select start_at as at, max(value)::float8 as steps from health_bucket
      where metric = 'steps' and start_at >= ${from.toISOString()}::timestamptz and start_at <= ${now.toISOString()}::timestamptz
      group by start_at`),
  ])

  const use: Span[] = [...pings]
  const fixes = new Map<string, { at: Date, lat: number, lon: number }[]>()
  for (const e of events) {
    const d = e.data as Record<string, unknown>
    const end = e.endAt ?? e.startAt
    if (e.source === 'screentime' && e.kind === 'app' && typeof d.platform === 'string' && PLATFORM_KIND[d.platform]) {
      use.push({ kind: PLATFORM_KIND[d.platform]!, start: e.startAt, end })
    } else if (tvAppOf(e, appsFrom) || onTv(e)) {
      use.push({ kind: 'tv', start: e.startAt, end })
    } else if (e.source === 'owntracks' && e.kind === 'location' && e.device && typeof d.lat === 'number' && typeof d.lon === 'number') {
      fixes.set(e.device, [...fixes.get(e.device) ?? [], { at: e.startAt, lat: d.lat, lon: d.lon }])
    }
  }
  // Playing on Jellyfin right now (sampled each minute): the TV, or the Mac's own Jellyfin client.
  for (const it of jfNow?.items ?? []) {
    const at = new Date(it.sampledAt)
    if (!it.isPlaying || now.getTime() - at.getTime() > 2 * MIN || at > now) continue
    const who = `${it.client ?? ''} ${it.device ?? ''}`
    use.push({ kind: /\bmac/i.test(who) && !/\btv\b/i.test(who) ? 'mac' : 'tv', start: new Date(at.getTime() - MIN), end: at })
  }

  const moves: Date[] = []
  for (const list of fixes.values()) {
    list.sort((a, b) => a.at.getTime() - b.at.getTime())
    for (let i = 1; i < list.length; i++) if (metres(list[i - 1]!, list[i]!) > MOVE_M) moves.push(list[i]!.at)
  }

  const stepsKnownUntil: Signals['stepsKnownUntil'] = {}
  for (const dev of Object.values(appDevices)) {
    const k = HEALTH_KIND[dev.platform]
    if (!k || !dev.lastHealthAt) continue
    const at = new Date(new Date(dev.lastHealthAt).getTime() - HEALTH_LAG)
    if (!stepsKnownUntil[k] || at > stepsKnownUntil[k]!) stepsKnownUntil[k] = at
  }

  return {
    use, moves, stepsKnownUntil, macVideo,
    stepMinutes: stepRows.map(r => ({ at: new Date(r.at), steps: Number(r.steps) })),
  }
}

// ---- reminders sent ----

export async function readSentToday(db: Db, dayStart: Date): Promise<SentReminder[]> {
  const rows = await db.select({ kind: reminder.kind, sentAt: reminder.sentAt, outcome: reminder.outcome, data: reminder.data }).from(reminder)
    .where(and(gte(reminder.sentAt, dayStart), inArray(reminder.kind, REMINDER_KINDS as ReminderKind[]))).orderBy(asc(reminder.sentAt), asc(reminder.id))
  return rows.map(r => ({
    kind: r.kind as ReminderKind, sentAt: r.sentAt, outcome: r.outcome,
    snoozeUntil: typeof r.data.snoozeUntil === 'string' ? new Date(r.data.snoozeUntil) : null,
  }))
}

// ---- the whole context ----

/** Every read of a reminders run, once. Everything after this is pure. */
export async function buildContext(db: Db, now: Date): Promise<{ ctx: RuleContext, devices: ReminderDevice[], last: Partial<Record<Kind, Date>>, macListening: boolean }> {
  await ensureBuiltins(db)
  const settings = await getReminderSettings(db)
  const today = localDate(now)
  const [{ night, dayStart, quietEventNow }, paused, devices, sig, habits, glass, macListening] = await Promise.all([
    nightContext(db, now, settings), pausedToday(db, now), listReminderDevices(db), readSignals(db, now), listHabits(db), glassMl(db),
    macListeningNow(db, now),
  ])
  const habit = (key: string) => habits.find(h => h.key === key)
  const valueOf = async (key: string) => {
    const h = habit(key)
    return h ? { value: (await dayValues(db, h, today, today)).get(today)?.value ?? 0, goal: goalOn(h.goals, today) } : { value: 0, goal: 0 }
  }
  const waterHabit = habit('water')
  const [water, doom, read, lastGlass, sentToday, coding, readingEvents, timer] = await Promise.all([
    valueOf('water'), valueOf('doom'), valueOf('reading'),
    waterHabit
      ? db.select({ at: habitLog.at }).from(habitLog).where(and(eq(habitLog.habitId, waterHabit.id), isNull(habitLog.undoneAt), gte(habitLog.at, dayStart), lte(habitLog.at, now))).orderBy(desc(habitLog.at)).limit(1)
      : Promise.resolve([]),
    readSentToday(db, dayStart),
    listEvents(db, { from: new Date(now.getTime() - LOOKBACK), to: now, sources: ['wakatime'] }),
    listEvents(db, { from: new Date(now.getTime() - READING_NOW), to: now, sources: ['kavita', 'hearth', 'book'] }),
    getSetting<Timer>(db, 'reading.timer'),
  ])

  const last = lastUse(sig, now)
  const codingEnds = coding.filter(e => laneOf(e) === 'coding').map(e => (e.endAt ?? e.startAt).getTime()).filter(t => t <= now.getTime())
  const ctx: RuleContext = {
    now, settings, night, dayStart, paused, quietEventNow, sentToday,
    water: { glasses: glass > 0 ? Math.floor(water.value / glass + 1e-9) : 0, goal: glass > 0 ? Math.round(water.goal / glass) : 0, lastAt: lastGlass[0]?.at ?? null },
    sitting: sittingSpell(sig, now),
    doom: { minutes: doom.value, limitMin: doom.goal },
    reading: {
      minutes: read.value, goalMin: read.goal,
      now: (timer !== null && !timer.pausedAt) || readingEvents.some(e => laneOf(e) === 'reading' && (e.endAt ?? e.startAt).getTime() >= now.getTime() - READING_NOW),
    },
    codingLastAt: codingEnds.length ? new Date(Math.max(...codingEnds)) : null,
    anyUseWithin5Min: Object.values(last).some(d => now.getTime() - d.getTime() <= 5 * MIN),
  }
  return { ctx, devices, last, macListening }
}
