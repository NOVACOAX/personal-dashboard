import type { NewEvent } from '../../events/store'
import { startOfLocalDay } from '../../lib/dates'
import { jsonFetch } from '../../lib/http'

const BASE = 'https://www.googleapis.com/calendar/v3'

export type GCalendar = { id: string; summary: string; summaryOverride?: string; selected?: boolean }
export type GEvent = {
  id: string
  status?: string
  summary?: string
  location?: string
  start: { dateTime?: string; date?: string }
  end: { dateTime?: string; date?: string }
  attendees?: unknown[]
}

export function calendarClient(token: string, fetchFn: typeof fetch) {
  const headers = { Authorization: `Bearer ${token}` }
  return {
    /** Calendars the user has ticked in Google Calendar. */
    async calendars(): Promise<GCalendar[]> {
      const out: GCalendar[] = []
      let pageToken = ''
      do {
        const res = await jsonFetch<{ items: GCalendar[]; nextPageToken?: string }>(
          `${BASE}/users/me/calendarList?maxResults=250${pageToken ? `&pageToken=${pageToken}` : ''}`, { headers }, fetchFn)
        out.push(...res.items)
        pageToken = res.nextPageToken ?? ''
      } while (pageToken)
      return out.filter(c => c.selected !== false)
    },
    async events(calendarId: string, timeMin: Date, timeMax: Date): Promise<GEvent[]> {
      const out: GEvent[] = []
      let pageToken = ''
      do {
        const q = new URLSearchParams({
          singleEvents: 'true', showDeleted: 'false', maxResults: '2500',
          timeMin: timeMin.toISOString(), timeMax: timeMax.toISOString(),
        })
        if (pageToken) q.set('pageToken', pageToken)
        const res = await jsonFetch<{ items: GEvent[]; nextPageToken?: string }>(
          `${BASE}/calendars/${encodeURIComponent(calendarId)}/events?${q}`, { headers }, fetchFn)
        out.push(...res.items)
        pageToken = res.nextPageToken ?? ''
      } while (pageToken)
      return out
    },
  }
}

/** A Google event → a calendar event. Descriptions are left out (private, and long). */
export function eventToEvent(calendarId: string, calendarName: string, e: GEvent): NewEvent | null {
  if (e.status === 'cancelled') return null
  const allDay = Boolean(e.start.date && !e.start.dateTime)
  const startAt = allDay ? startOfLocalDay(e.start.date!) : new Date(e.start.dateTime!)
  const endAt = allDay ? (e.end.date ? startOfLocalDay(e.end.date) : null) : (e.end.dateTime ? new Date(e.end.dateTime) : null)
  if (Number.isNaN(startAt.getTime())) return null
  return {
    source: 'calendar',
    kind: 'calendar',
    startAt,
    endAt,
    externalId: `${calendarId}:${e.id}`,
    data: {
      calendar: calendarName,
      title: e.summary ?? '(no title)',
      location: e.location ?? null,
      status: e.status ?? 'confirmed',
      allDay,
      attendees: e.attendees?.length ?? 0,
    },
  }
}
