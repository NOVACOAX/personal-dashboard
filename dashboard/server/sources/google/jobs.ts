import type { Db } from '../../db/client'
import { eq } from 'drizzle-orm'
import { event } from '../../db/schema'
import { type NewEvent, deleteEvents, replaceWindow } from '../../events/store'
import { addDays, localDate, startOfLocalDay } from '../../lib/dates'
import { defineJob } from '../../jobs/runner'
import { getSetting, setSetting } from '../../settings/store'
import { google } from './auth'
import { type GCalendar, calendarClient, eventToEvent } from './calendar'

async function clientFor(db: Db, fetchFn: typeof fetch, now: () => Date) {
  const status = await google.status(db)
  if (status !== 'connected' && status !== 'reconnect-needed') return null
  return calendarClient(await google.getAccessToken(db, fetchFn, now), fetchFn)
}

/**
 * Re-read [from, to) for every selected calendar and make it match exactly, so moved and
 * cancelled events don't linger. Deletion is scoped per calendar by the `<calendarId>:` prefix.
 */
async function syncWindow(db: Db, client: ReturnType<typeof calendarClient>, calendars: GCalendar[], from: Date, to: Date) {
  let events = 0
  for (const cal of calendars) {
    const name = cal.summaryOverride ?? cal.summary
    const mapped = (await client.events(cal.id, from, to)).map(e => eventToEvent(cal.id, name, e, { own: cal.accessRole === 'owner' })).filter((e): e is NewEvent => e !== null)
    await replaceWindow(db, 'calendar', ['calendar'], from, to, mapped, { prefix: `${cal.id}:` })
    events += mapped.length
  }
  return events
}

export const calendarSync = defineJob({
  name: 'calendar-sync',
  cron: '*/30 * * * *',
  async run({ db, fetch, now }) {
    const client = await clientFor(db, fetch, now)
    if (!client) return { skipped: 'not-connected' }
    const today = localDate(now())
    const calendars = await client.calendars()
    const events = await syncWindow(db, client, calendars, startOfLocalDay(addDays(today, -2)), startOfLocalDay(addDays(today, 60)))
    return { calendars: calendars.length, events }
  },
})

export const calendarBackfill = defineJob({
  name: 'calendar-backfill',
  cron: '40 4 * * *',
  runOnBoot: true,
  async run({ db, fetch, now }) {
    if (await getSetting<boolean>(db, 'calendar.backfillDone')) return { skipped: 'already-done' }
    const client = await clientFor(db, fetch, now)
    if (!client) return { skipped: 'not-connected' }
    const calendars = await client.calendars()
    let end = addDays(localDate(now()), -2)
    let events = 0
    for (let w = 0; w < 12; w++) {
      const start = addDays(end, -30)
      events += await syncWindow(db, client, calendars, startOfLocalDay(start), startOfLocalDay(end))
      end = start
    }
    await setSetting(db, 'calendar.backfillDone', true)
    return { windows: 12, events }
  },
})

/**
 * Weekly: re-read the last 90 days (events edited or cancelled after they passed) and drop events of
 * calendars no longer ticked or no longer existing.
 */
export const calendarRecheck = defineJob({
  name: 'calendar-recheck',
  cron: '0 6 * * 0',
  async run({ db, fetch, now }) {
    const client = await clientFor(db, fetch, now)
    if (!client) return { skipped: 'not-connected' }
    const today = localDate(now())
    const calendars = await client.calendars()
    const events = await syncWindow(db, client, calendars, startOfLocalDay(addDays(today, -90)), startOfLocalDay(addDays(today, -2)))
    const keep = calendars.map(c => `${c.id}:`)
    const stored = await db.select({ externalId: event.externalId }).from(event).where(eq(event.source, 'calendar'))
    const orphans = stored.map(s => s.externalId).filter(id => !keep.some(p => id.startsWith(p)))
    const droppedCalendars = new Set(orphans.map(id => id.slice(0, id.lastIndexOf(':')))).size
    for (let i = 0; i < orphans.length; i += 1000) await deleteEvents(db, 'calendar', orphans.slice(i, i + 1000))
    return { calendars: calendars.length, events, droppedCalendars, removed: orphans.length }
  },
})
