import { inArray } from 'drizzle-orm'
import type { Db } from '../db/client'
import { calendarQuiet } from '../db/schema'
import type { EventRow } from '../events/store'

const data = (e: EventRow) => e.data as Record<string, unknown>

const MULTI_DAY_MS = 24 * 60 * 60_000

/**
 * Whether a calendar event counts for reminders (spec §5.8): timed, on the owner's own calendar, and accepted.
 * All-day and multi-day events (a day or longer), shared calendars and events declined, marked maybe or not
 * answered are ignored.
 */
export function qualifies(e: EventRow): boolean {
  const d = data(e)
  const multiDay = e.endAt !== null && e.endAt.getTime() - e.startAt.getTime() >= MULTI_DAY_MS
  return e.source === 'calendar' && d.allDay !== true && !multiDay && d.own === true && d.response === 'accepted' && d.status !== 'cancelled'
}

/** The calendar id part of `<calendarId>:<eventId>` (Google's event ids have no colon). */
const calendarIdOf = (externalId: string) => externalId.slice(0, externalId.lastIndexOf(':'))

/** The keys a quiet mark is stored under: this event, and its series if it repeats. */
export function quietKey(e: EventRow): { event: string, series: string | null } {
  const seriesId = typeof data(e).seriesId === 'string' ? data(e).seriesId as string : null
  return { event: `event:${e.externalId}`, series: seriesId ? `series:${calendarIdOf(e.externalId)}:${seriesId}` : null }
}

export async function quietKeys(db: Db): Promise<Set<string>> {
  return new Set((await db.select({ key: calendarQuiet.key }).from(calendarQuiet)).map(r => r.key))
}

/** Whether an event is marked quiet, and by which mark (the series one wins). */
export function quietScope(e: EventRow, keys: Set<string>): 'event' | 'series' | null {
  const k = quietKey(e)
  if (k.series && keys.has(k.series)) return 'series'
  return keys.has(k.event) ? 'event' : null
}

export async function setQuiet(db: Db, e: EventRow, scope: 'event' | 'series', quiet: boolean): Promise<void> {
  const k = quietKey(e)
  const key = scope === 'series' ? k.series! : k.event
  if (quiet) await db.insert(calendarQuiet).values({ key }).onConflictDoNothing()
  // Turning a series off also clears this occurrence's own mark, so the event really goes back to normal.
  else await db.delete(calendarQuiet).where(inArray(calendarQuiet.key, scope === 'series' ? [key, k.event] : [key]))
}

