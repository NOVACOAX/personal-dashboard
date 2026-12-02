import { fmtClock } from './format'

/** One row of GET /api/reminders/recent. */
export interface RecentReminder {
  id: number
  kind: string
  deviceTokenId: number | null
  title: string
  sentAt: string
  outcome: 'acted' | 'snoozed' | 'ignored' | 'cleared' | 'failed' | null
  outcomeAt: string | null
  error: string | null
}

export type DeviceKind = 'mac' | 'iphone' | 'android'
export const KIND_LABELS: Record<DeviceKind, string> = { mac: 'Mac', iphone: 'iPhone', android: 'Android' }

export interface ReminderDevice {
  deviceTokenId: number, name: string, topic: string | null, kind: DeviceKind | null, lastUsedAt: string | null, subscribed: boolean
  /** A Mac's newest presence ping, and whether Hearth's listener was open then; null for other kinds. */
  lastPingAt: string | null, listening: boolean | null
}

/** Mac Hearth pings every minute; a ping older than this means it isn't (the server's MAC_ACTIVE). */
const LISTEN_FRESH_MS = 2 * 60_000

/** A Mac row's line: "Listening · 14:05", "Not listening · last heard 13:10" or "Hearth hasn't checked in". */
export function listeningLine(d: Pick<ReminderDevice, 'kind' | 'lastPingAt' | 'listening'>, now: Date): { text: string, tone: 'plain' | 'good' | 'bad' } | null {
  if (d.kind !== 'mac') return null
  if (!d.lastPingAt) return { text: "Hearth hasn't checked in", tone: 'plain' }
  const fresh = now.getTime() - new Date(d.lastPingAt).getTime() <= LISTEN_FRESH_MS
  if (fresh && d.listening) return { text: `Listening · ${fmtClock(d.lastPingAt)}`, tone: 'good' }
  return { text: `Not listening · last heard ${fmtClock(d.lastPingAt)}`, tone: 'bad' }
}

/** How the last test to a device went: "Sent 14:05", "Tapped 14:06" or "Failed: ntfy unreachable". */
export function lastTestLine(recent: RecentReminder[], deviceTokenId: number): { text: string, tone: 'plain' | 'good' | 'bad' } | null {
  const last = recent.filter(r => r.kind === 'test' && r.deviceTokenId === deviceTokenId).sort((a, b) => b.id - a.id)[0]
  if (!last) return null
  if (last.outcome === 'acted') return { text: `Tapped ${fmtClock(last.outcomeAt ?? last.sentAt)}`, tone: 'good' }
  if (last.outcome === 'failed') return { text: last.error ? `Failed: ${last.error}` : 'Failed', tone: 'bad' }
  return { text: `Sent ${fmtClock(last.sentAt)}`, tone: 'plain' }
}

/** A calendar event's "Quiet during this" state (GET /api/calendar/quiet, and Today's calendar rows). */
export interface QuietState { externalId: string; seriesId: string | null; quiet: boolean; quietScope: 'event' | 'series' | null; counts: boolean }

// ---- Settings › Reminders (build 2) ----

export type HHMM = string
export interface Night { bed: HHMM; wake: HHMM; stopWork: HHMM }
export type Nights = Record<1 | 2 | 3 | 4 | 5 | 6 | 7, Night>
/** GET/PUT /api/reminders/settings. */
export interface ReminderSettings {
  nights: Nights
  water: { on: boolean; gapMin: number; snoozeMin: number }
  walk: { on: boolean; sittingMin: number; snoozeMin: number }
  doom: { on: boolean; warnMin: number }
  reading: { on: boolean; at: HHMM }
  stopWork: { on: boolean }
  sleep: { on: boolean; windDownMin: number; afterBedMin: number }
  eyeBreaks: { on: boolean; everyMin: number; resetAwayMin: number }
  earlyStartLeadMin: number
}

/** One row of GET /api/reminders/history. */
export interface HistoryReminder {
  id: number
  kind: string
  device: string | null
  title: string
  message: string
  sentAt: string
  outcome: RecentReminder['outcome']
  outcomeAt: string | null
}

export const NIGHT_NAMES = ['Monday night', 'Tuesday night', 'Wednesday night', 'Thursday night', 'Friday night', 'Saturday night', 'Sunday night']

const OUTCOMES: Record<NonNullable<RecentReminder['outcome']>, string> = { acted: 'Tapped', snoozed: 'Snoozed', ignored: 'Ignored', cleared: 'Cleared', failed: 'Failed' }
export const outcomeLabel = (o: RecentReminder['outcome']): string => (o ? OUTCOMES[o] : 'Sent')

/** Every night as Monday's (a copy, not shared objects). */
export function sameEveryNight(nights: Nights): Nights {
  const m = nights[1]
  return Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map(d => [d, { ...m }])) as unknown as Nights
}

/** The PUT's 400 ("Bad reminder settings: nights.3.bed: …; water.gapMin: …") as messages by field path. */
export function settingsErrors(message: string): Record<string, string> {
  const m = /^Bad reminder settings: (.*)$/.exec(message)
  if (!m) return {}
  return Object.fromEntries(m[1]!.split('; ').map((part) => {
    const i = part.indexOf(': ')
    return i < 0 ? [part, ''] : [part.slice(0, i), part.slice(i + 2)]
  }))
}
