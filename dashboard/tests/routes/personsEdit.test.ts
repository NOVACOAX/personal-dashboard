import type { Db } from '../../server/db/client'
import { insertPerson } from '../../server/people/store'
import { setSetting } from '../../server/settings/store'
import { runJob } from '../../server/jobs/runner'
import { contactsSync } from '../../server/sources/google/contactsJob'
import { createTestDb } from '../helpers/db'
import { fakeFetch } from '../helpers/fetch'
import { callRoute, statusOf } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))
beforeEach(async () => { db = await createTestDb() })
afterEach(() => { vi.unstubAllGlobals() })

type Settings = { sendDefaults: Record<string, boolean>; contacts: { connected: boolean; permission: boolean; lastRun: string | null }; immich: { canRename: boolean | null } }

test('sendDefaults default and saved', async () => {
  const get = () => callRoute<Settings>('../../server/api/settings/people.get.ts', { params: {} })
  expect(await get()).toEqual({
    sendDefaults: { name: false, phone: true, email: true, address: true, birthday: true, notes: true, photo: false },
    contacts: { connected: false, permission: false, lastRun: null },
    immich: { canRename: null },
    me: null,
  })
  await callRoute('../../server/api/settings/people.put.ts', { params: {}, body: { sendDefaults: { name: true, phone: false } } })
  expect((await get()).sendDefaults).toMatchObject({ name: true, phone: false, email: true })
  expect(await statusOf(callRoute('../../server/api/settings/people.put.ts', { params: {}, body: { sendDefaults: { nickname: true } } }))).toBe(400)
})

test('Settings shows the Contacts permission and the last real sync', async () => {
  await setSetting(db, 'google.client', { clientId: 'gid', clientSecret: 's' })
  await setSetting(db, 'google.token', { refreshToken: 'r', accessToken: 'tok', expiresAt: Date.parse('2100-01-01'), scope: 'https://www.googleapis.com/auth/contacts' })
  await setSetting(db, 'google.status', 'connected')
  await setSetting(db, 'immich.canRename', false)
  await runJob(db, contactsSync, { fetch: fakeFetch({ 'people/me/connections': { connections: [], nextSyncToken: 's' } }) })
  const s = await callRoute<Settings>('../../server/api/settings/people.get.ts', { params: {} })
  expect(s.contacts).toMatchObject({ connected: true, permission: true })
  expect(s.contacts.lastRun).toMatch(/^\d{4}-/)
  expect(s.immich.canRename).toBe(false)
})

test('PATCH fields validates the field and the value', async () => {
  const p = await insertPerson(db, { name: 'Amani Test' })
  const patch = (b: unknown) => callRoute('../../server/api/persons/[id]/fields.patch.ts', { params: { id: String(p.id) }, body: b })
  expect(await statusOf(patch({ field: 'shoeSize', value: 42 }))).toBe(400)
  expect(await statusOf(patch({ field: 'phone', value: 'not a list' }))).toBe(400)
  expect(await statusOf(patch({ field: 'name', value: '   ' }))).toBe(400)
  expect(await statusOf(patch({ field: 'birthday', value: { month: 13, day: 1 } }))).toBe(400)
  expect(await statusOf(callRoute('../../server/api/persons/[id]/fields.patch.ts', { params: { id: '999' }, body: { field: 'notes', value: 'x' } }))).toBe(404)
  vi.stubGlobal('fetch', fakeFetch({}))
  expect(await patch({ field: 'notes', value: 'Likes tea' })).toEqual({ ok: true, contacts: 'no-contact' })
})

test('POST /api/persons and hide go through the routes', async () => {
  vi.stubGlobal('fetch', fakeFetch({}))
  const { storeContacts } = await import('../../server/sources/google/contactsJob')
  await storeContacts(db, [{ resourceName: 'people/c1', etag: 'e', names: [{ displayName: 'Amani Test' }] }])
  const { id } = await callRoute<{ id: number }>('../../server/api/persons/index.post.ts', { params: {}, body: { contact: 'people/c1' } })
  expect(await statusOf(callRoute('../../server/api/persons/index.post.ts', { params: {}, body: { contact: 'people/c1' } }))).toBe(409)
  expect(await statusOf(callRoute('../../server/api/persons/index.post.ts', { params: {}, body: {} }))).toBe(400)
  await callRoute('../../server/api/persons/[id]/hide.post.ts', { params: { id: String(id) } })
  expect(await statusOf(callRoute('../../server/api/persons/[id].get.ts', { params: { id: String(id) } }))).toBe(404)
})

test('This is me: saved, cleared, and only for a visible profile', async () => {
  const p = await insertPerson(db, { name: 'Amani Test' })
  const removed = await insertPerson(db, { name: 'Baraka Sample', hiddenAt: new Date() })
  const put = (b: unknown) => callRoute<Settings>('../../server/api/settings/people.put.ts', { params: {}, body: b })
  expect((await put({ me: p.id })).me).toBe(p.id)
  expect((await callRoute<{ isMe: boolean }>('../../server/api/persons/[id].get.ts', { params: { id: String(p.id) } })).isMe).toBe(true)
  expect((await put({ sendDefaults: { name: true } })).me).toBe(p.id)
  expect((await put({ me: null })).me).toBeNull()
  expect(await statusOf(put({ me: 999 }))).toBe(400)
  expect(await statusOf(put({ me: removed.id }))).toBe(400)
})
