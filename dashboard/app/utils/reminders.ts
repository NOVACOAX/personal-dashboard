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

export interface ReminderDevice { deviceTokenId: number, name: string, topic: string | null, kind: DeviceKind | null, lastUsedAt: string | null }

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
