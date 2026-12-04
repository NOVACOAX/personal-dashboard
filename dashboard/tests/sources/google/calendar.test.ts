import { createTestDb } from '../../helpers/db'
import { fakeFetch } from '../../helpers/fetch'
import { listEvents } from '../../../server/events/store'
import { runJob } from '../../../server/jobs/runner'
import { getSetting, setSetting } from '../../../server/settings/store'
import { google } from '../../../server/sources/google/auth'
import { calendarBackfill, calendarSync } from '../../../server/sources/google/jobs'
import { eventToEvent } from '../../../server/sources/google/calendar'

const now = () => new Date('2026-11-18T09:00:00Z')
const all = { from: new Date('2025-01-01Z'), to: new Date('2027-06-01Z') }

async function connected() {
  const db = await createTestDb()
  await setSetting(db, 'google.client', { clientId: 'gid', clientSecret: 'gsecret' })
  await setSetting(db, 'google.token', { refreshToken: 'r', accessToken: 'tok', expiresAt: Date.parse('2100-01-01'), scope: '' })
  await setSetting(db, 'google.status', 'connected')
  return db
}
const gEvent = (id: string, start: string, end: string, over: Record<string, unknown> = {}) =>
  ({ id, status: 'confirmed', summary: `Event ${id}`, location: 'Office', start: { dateTime: start }, end: { dateTime: end }, attendees: [{}, {}], description: 'secret notes', ...over })

test('authorize URL asks for offline calendar read and contacts access with the loopback redirect', async () => {
  const db = await connected()
  const url = new URL(await google.authorizeUrl(db))
  expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
  expect(Object.fromEntries(url.searchParams)).toMatchObject({
    client_id: 'gid', response_type: 'code', redirect_uri: 'http://127.0.0.1:8888/callback',
    scope: 'https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/contacts', access_type: 'offline', prompt: 'consent',
  })
  expect(await getSetting(db, 'google.oauthState')).toBe(url.searchParams.get('state'))
})

test('code exchange sends the client credentials in the body (Google style)', async () => {
  const db = await connected()
  const fetch = fakeFetch({ 'oauth2.googleapis.com/token': { access_token: 'a', refresh_token: 'r2', expires_in: 3599, scope: 'cal' } })
  const state = new URL(await google.authorizeUrl(db)).searchParams.get('state')!
  await google.finish(db, 'the-code', state, fetch, now)
  const body = new URLSearchParams(String(fetch.calls[0].init!.body))
  expect(Object.fromEntries(body)).toMatchObject({ grant_type: 'authorization_code', code: 'the-code', client_id: 'gid', client_secret: 'gsecret' })
  expect(await getSetting(db, 'google.status')).toBe('connected')
  await expect(google.finish(db, 'again', state, fetch, now)).rejects.toThrow('state')
})

test('timed events map with title, location and attendee count, without descriptions', () => {
  const e = eventToEvent('cal1', 'Work', gEvent('e1', '2026-11-18T10:00:00+03:00', '2026-11-18T11:00:00+03:00'))!
  expect(e).toMatchObject({ source: 'calendar', kind: 'calendar', externalId: 'cal1:e1',
    startAt: new Date('2026-11-18T07:00:00Z'), endAt: new Date('2026-11-18T08:00:00Z'),
    data: { calendar: 'Work', title: 'Event e1', location: 'Office', allDay: false, attendees: 2 } })
  expect(JSON.stringify(e)).not.toContain('secret notes')
})

test('all-day event starts at Nairobi midnight', () => {
  const e = eventToEvent('cal1', 'Home', gEvent('d1', '', '', { start: { date: '2026-11-20' }, end: { date: '2026-11-21' } }))!
  expect(e).toMatchObject({ startAt: new Date('2026-11-19T21:00:00Z'), endAt: new Date('2026-11-20T21:00:00Z'), data: { allDay: true } })
})

test('moved event moves, cancelled event disappears', async () => {
  const db = await connected()
  const calList = { items: [{ id: 'cal1', summary: 'Work', selected: true }] }
  const v1 = { items: [gEvent('a', '2026-11-19T10:00:00Z', '2026-11-19T11:00:00Z'), gEvent('b', '2026-11-20T10:00:00Z', '2026-11-20T11:00:00Z')] }
  await runJob(db, calendarSync, { fetch: fakeFetch({ '/calendarList': calList, '/calendars/cal1/events': v1 }), now })
  const v2 = { items: [gEvent('a', '2026-11-21T10:00:00Z', '2026-11-21T11:00:00Z')] }
  await runJob(db, calendarSync, { fetch: fakeFetch({ '/calendarList': calList, '/calendars/cal1/events': v2 }), now })
  const ev = await listEvents(db, all)
  expect(ev.map(e => [e.externalId, e.startAt.toISOString()])).toEqual([['cal1:a', '2026-11-21T10:00:00.000Z']])
})

test("one calendar's sync never deletes another calendar's events", async () => {
  const db = await connected()
  const both = { items: [{ id: 'cal1', summary: 'Work', selected: true }, { id: 'cal2', summary: 'Home', selected: true }] }
  await runJob(db, calendarSync, { fetch: fakeFetch({ '/calendarList': both, '/calendars/cal1/events': { items: [gEvent('a', '2026-11-19T10:00:00Z', '2026-11-19T11:00:00Z')] }, '/calendars/cal2/events': { items: [gEvent('h', '2026-11-19T10:00:00Z', '2026-11-19T11:00:00Z')] } }), now })
  const onlyFirst = { items: [{ id: 'cal1', summary: 'Work', selected: true }, { id: 'cal2', summary: 'Home', selected: false }] }
  await runJob(db, calendarSync, { fetch: fakeFetch({ '/calendarList': onlyFirst, '/calendars/cal1/events': { items: [] } }), now })
  expect((await listEvents(db, all)).map(e => e.externalId)).toEqual(['cal2:h'])
})

test('pages of events are followed', async () => {
  const db = await connected()
  const fetch = fakeFetch({
    '/calendarList': { items: [{ id: 'cal1', summary: 'Work' }] },
    'pageToken=p2': { items: [gEvent('z', '2026-11-22T10:00:00Z', '2026-11-22T11:00:00Z')] },
    '/calendars/cal1/events': { items: [gEvent('y', '2026-11-21T10:00:00Z', '2026-11-21T11:00:00Z')], nextPageToken: 'p2' },
  })
  expect((await runJob(db, calendarSync, { fetch, now })).stats).toMatchObject({ calendars: 1, events: 2 })
})

test('backfill reads 12 monthly windows once', async () => {
  const db = await connected()
  const fetch = fakeFetch({ '/calendarList': { items: [{ id: 'cal1', summary: 'Work' }] }, '/calendars/cal1/events': { items: [] } })
  expect((await runJob(db, calendarBackfill, { fetch, now })).stats).toMatchObject({ windows: 12 })
  expect((await runJob(db, calendarBackfill, { fetch, now })).stats).toEqual({ skipped: 'already-done' })
})

test('jobs skip quietly until Google is connected', async () => {
  const db = await createTestDb()
  expect((await runJob(db, calendarSync, { fetch: fakeFetch({}), now })).stats).toEqual({ skipped: 'not-connected' })
})

describe('own, response and series (stage 3 reminders)', () => {
  const own = { own: true }
  const t = (over: Record<string, unknown>, cal = own) =>
    eventToEvent('cal1', 'Work', gEvent('x', '2026-11-18T10:00:00+03:00', '2026-11-18T11:00:00+03:00', over), cal)!.data

  test('accepted attendee → response accepted', () => {
    expect(t({ attendees: [{ email: 'a' }, { self: true, responseStatus: 'accepted' }] })).toMatchObject({ response: 'accepted', own: true })
  })
  test('declined → declined', () => {
    expect(t({ attendees: [{ self: true, responseStatus: 'declined' }, {}] }).response).toBe('declined')
  })
  test('no attendees, organizer.self → accepted', () => {
    expect(t({ attendees: undefined, organizer: { self: true } }).response).toBe('accepted')
    expect(t({ attendees: undefined, creator: { self: true } }).response).toBe('accepted')
  })
  test('no attendees, not self → null', () => {
    expect(t({ attendees: undefined, organizer: { email: 'x' } }).response).toBeNull()
  })
  test('recurringEventId → seriesId', () => {
    expect(t({ recurringEventId: 'ser1' }).seriesId).toBe('ser1')
    expect(t({}).seriesId).toBeNull()
  })
  test('reader calendar → own false', () => {
    expect(t({}, { own: false }).own).toBe(false)
  })
  test('the sync passes ownership from accessRole', async () => {
    const db = await connected()
    const cals = { items: [{ id: 'cal1', summary: 'Mine', selected: true, accessRole: 'owner' }, { id: 'cal2', summary: 'Shared', selected: true, accessRole: 'reader' }] }
    const ev = { items: [gEvent('a', '2026-11-19T10:00:00Z', '2026-11-19T11:00:00Z')] }
    await runJob(db, calendarSync, { fetch: fakeFetch({ '/calendarList': cals, '/calendars/cal1/events': ev, '/calendars/cal2/events': ev }), now })
    const rows = await listEvents(db, all)
    expect(Object.fromEntries(rows.map(e => [e.externalId, e.data.own]))).toEqual({ 'cal1:a': true, 'cal2:a': false })
  })
})

test('guests are attendee emails without self, lower case', () => {
  const e = eventToEvent('cal1', 'Work', gEvent('g1', '2026-11-18T10:00:00+03:00', '2026-11-18T11:00:00+03:00', {
    attendees: [{ email: 'Amani@Example.com' }, { email: 'me@example.com', self: true }, { displayName: 'No email' }, { email: 'baraka@example.com' }],
  }))!
  expect(e.data.guests).toEqual(['amani@example.com', 'baraka@example.com'])
  expect(eventToEvent('cal1', 'Work', gEvent('g2', '2026-11-18T10:00:00+03:00', '2026-11-18T11:00:00+03:00', { attendees: undefined }))!.data.guests).toEqual([])
})
