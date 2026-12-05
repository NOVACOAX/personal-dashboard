import { eq } from 'drizzle-orm'
import { createTestDb } from '../../helpers/db'
import { fakeFetch } from '../../helpers/fetch'
import { contact } from '../../../server/db/schema'
import { runJob } from '../../../server/jobs/runner'
import { getSetting, setSetting } from '../../../server/settings/store'
import { google } from '../../../server/sources/google/auth'
import { calendarSync } from '../../../server/sources/google/jobs'
import { contactsSync } from '../../../server/sources/google/contactsJob'

const now = () => new Date('2026-12-04T09:00:00Z')
const BOTH = 'https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/contacts'

async function connected(scope = BOTH, status = 'connected') {
  const db = await createTestDb()
  await setSetting(db, 'google.client', { clientId: 'gid', clientSecret: 'gsecret' })
  await setSetting(db, 'google.token', { refreshToken: 'r', accessToken: 'tok', expiresAt: Date.parse('2100-01-01'), scope })
  await setSetting(db, 'google.status', status)
  return db
}

const person = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  resourceName: `people/${id}`,
  etag: `e-${id}-1`,
  names: [{ displayName: name, givenName: name.split(' ')[0] }],
  phoneNumbers: [{ value: '+254 700 000 001', type: 'mobile' }],
  ...over,
})

const rows = async (db: Awaited<ReturnType<typeof createTestDb>>) =>
  Object.fromEntries((await db.select().from(contact)).map(r => [r.resourceName, r]))

test('authorize URL asks for calendar read and contacts', async () => {
  const db = await connected()
  const url = new URL(await google.authorizeUrl(db))
  expect(url.searchParams.get('scope')).toBe(BOTH)
})

test('first sync lists every contact and stores the sync token', async () => {
  const db = await connected()
  const fetch = fakeFetch({
    'people/me/connections': { connections: [person('c1', 'Amani Test'), person('c2', 'Baraka Sample')], nextSyncToken: 'sync-1' },
  })
  const r = await runJob(db, contactsSync, { fetch, now })
  expect(r.stats).toMatchObject({ changed: 2, deleted: 0, full: true })
  const url = new URL(fetch.calls[0].url)
  expect(url.searchParams.get('requestSyncToken')).toBe('true')
  expect(url.searchParams.get('personFields')).toContain('phoneNumbers')
  expect(fetch.calls[0].init?.headers).toMatchObject({ Authorization: 'Bearer tok' })
  const stored = await rows(db)
  expect(stored['people/c1']).toMatchObject({ displayName: 'Amani Test', etag: 'e-c1-1', deletedAt: null })
  expect((stored['people/c2'].data as { phoneNumbers: unknown[] }).phoneNumbers).toHaveLength(1)
  expect(await getSetting(db, 'contacts.syncToken')).toBe('sync-1')
})

test('pages are followed and the display name falls back to an email, then a phone', async () => {
  const db = await connected()
  const fetch = fakeFetch({
    'pageToken=p2': { connections: [person('c3', '', { names: undefined, phoneNumbers: [{ value: '+254 700 000 009' }] })], nextSyncToken: 'sync-2' },
    'people/me/connections': { connections: [person('c4', '', { names: [], emailAddresses: [{ value: 'someone@example.com' }] })], nextPageToken: 'p2' },
  })
  expect((await runJob(db, contactsSync, { fetch, now })).stats).toMatchObject({ changed: 2, deleted: 0, full: true })
  const stored = await rows(db)
  expect(stored['people/c4'].displayName).toBe('someone@example.com')
  expect(stored['people/c3'].displayName).toBe('+254 700 000 009')
  expect(await getSetting(db, 'contacts.syncToken')).toBe('sync-2')
})

test('a later sync sends the token and applies changes and deletions', async () => {
  const db = await connected()
  await runJob(db, contactsSync, { fetch: fakeFetch({ 'people/me/connections': { connections: [person('c1', 'Amani Test'), person('c2', 'Baraka Sample')], nextSyncToken: 'sync-1' } }), now })
  const fetch = fakeFetch({
    'people/me/connections': {
      connections: [
        person('c1', 'Amani Test', { etag: 'e-c1-2', phoneNumbers: [{ value: '+254 700 000 002' }] }),
        { resourceName: 'people/c2', etag: 'e-c2-x', metadata: { deleted: true } },
      ],
      nextSyncToken: 'sync-2',
    },
  })
  expect((await runJob(db, contactsSync, { fetch, now })).stats).toMatchObject({ changed: 1, deleted: 1, full: false })
  expect(new URL(fetch.calls[0].url).searchParams.get('syncToken')).toBe('sync-1')
  const stored = await rows(db)
  expect(stored['people/c1'].etag).toBe('e-c1-2')
  expect((stored['people/c1'].data as { phoneNumbers: { value: string }[] }).phoneNumbers[0].value).toBe('+254 700 000 002')
  expect(stored['people/c2'].deletedAt).toBeInstanceOf(Date)
  expect(stored['people/c2'].displayName).toBe('Baraka Sample')
  expect(await getSetting(db, 'contacts.syncToken')).toBe('sync-2')
})

test('an expired sync token (410) runs one full list and marks the missing contacts deleted', async () => {
  const db = await connected()
  await runJob(db, contactsSync, { fetch: fakeFetch({ 'people/me/connections': { connections: [person('c1', 'Amani Test'), person('c2', 'Baraka Sample')], nextSyncToken: 'sync-1' } }), now })
  const fetch = fakeFetch({
    'syncToken=sync-1': { status: 410, body: { error: { code: 410, message: 'Sync token is expired.' } } },
    'people/me/connections': { connections: [person('c1', 'Amani Test')], nextSyncToken: 'sync-9' },
  })
  expect((await runJob(db, contactsSync, { fetch, now })).stats).toMatchObject({ changed: 1, deleted: 1, full: true })
  expect(fetch.calls).toHaveLength(2)
  const stored = await rows(db)
  expect(stored['people/c1'].deletedAt).toBeNull()
  expect(stored['people/c2'].deletedAt).toBeInstanceOf(Date)
  expect(await getSetting(db, 'contacts.syncToken')).toBe('sync-9')
})

test('Google\'s 400 EXPIRED_SYNC_TOKEN counts as an expired token too', async () => {
  const db = await connected()
  await setSetting(db, 'contacts.syncToken', 'old')
  const fetch = fakeFetch({
    'syncToken=old': { status: 400, body: { error: { code: 400, status: 'FAILED_PRECONDITION', message: 'Sync token is expired.', details: [{ reason: 'EXPIRED_SYNC_TOKEN' }] } } },
    'people/me/connections': { connections: [person('c1', 'Amani Test')], nextSyncToken: 'sync-9' },
  })
  expect((await runJob(db, contactsSync, { fetch, now })).stats).toMatchObject({ changed: 1, deleted: 0, full: true })
})

test('a contact that comes back after a deletion is no longer marked deleted', async () => {
  const db = await connected()
  await runJob(db, contactsSync, { fetch: fakeFetch({ 'people/me/connections': { connections: [{ resourceName: 'people/c1', etag: 'x', metadata: { deleted: true } }], nextSyncToken: 's1' } }), now })
  expect(await rows(db)).toEqual({})
  await runJob(db, contactsSync, { fetch: fakeFetch({ 'people/me/connections': { connections: [person('c1', 'Amani Test')], nextSyncToken: 's2' } }), now })
  await db.update(contact).set({ deletedAt: new Date() }).where(eq(contact.resourceName, 'people/c1'))
  await runJob(db, contactsSync, { fetch: fakeFetch({ 'people/me/connections': { connections: [person('c1', 'Amani Test', { etag: 'e2' })], nextSyncToken: 's3' } }), now })
  expect((await rows(db))['people/c1'].deletedAt).toBeNull()
})

test('no contacts permission: skipped, nothing fetched; the calendar keeps working', async () => {
  const db = await connected('https://www.googleapis.com/auth/calendar.readonly')
  const fetch = fakeFetch({})
  expect((await runJob(db, contactsSync, { fetch, now })).stats).toEqual({ skipped: 'no-contacts-permission' })
  expect(fetch.calls).toHaveLength(0)
  const cal = fakeFetch({ '/calendarList': { items: [{ id: 'cal1', summary: 'Work' }] }, '/calendars/cal1/events': { items: [] } })
  expect((await runJob(db, calendarSync, { fetch: cal, now })).ok).toBe(true)
})

test('contacts.readonly is not the contacts permission', async () => {
  const db = await connected('https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/contacts.readonly')
  expect((await runJob(db, contactsSync, { fetch: fakeFetch({}), now })).stats).toEqual({ skipped: 'no-contacts-permission' })
})

test('reconnect-needed: skipped as not connected, Google settings untouched', async () => {
  const db = await connected(BOTH, 'reconnect-needed')
  const fetch = fakeFetch({})
  expect((await runJob(db, contactsSync, { fetch, now })).stats).toEqual({ skipped: 'not-connected' })
  expect(fetch.calls).toHaveLength(0)
  expect(await getSetting(db, 'google.status')).toBe('reconnect-needed')
  const fresh = await createTestDb()
  expect((await runJob(fresh, contactsSync, { fetch, now })).stats).toEqual({ skipped: 'not-connected' })
})
