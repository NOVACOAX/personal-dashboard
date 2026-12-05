import type { Db } from '../../server/db/client'
import { applyEdit, createPerson, hidePerson, resendField, useContactsValue } from '../../server/people/edit'
import { buildProfile } from '../../server/people/profile'
import { contactByResource, getPerson, insertPerson } from '../../server/people/store'
import { getSetting, setSetting } from '../../server/settings/store'
import { createTestDb } from '../helpers/db'
import { fakeFetch } from '../helpers/fetch'
import { contacts, gcontact, immichSnap } from '../helpers/people'

const now = () => new Date('2026-12-04T09:00:00Z')
const BOTH = 'https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/contacts'
const PHONE1 = [{ value: '+254 700 000 001', type: 'mobile' }]
const PHONE2 = [{ value: '+254 700 000 002', type: 'mobile' }]
const PHONE3 = [{ value: '+254 700 000 003', type: 'mobile' }]

async function setup(scope = BOTH) {
  const db = await createTestDb()
  await setSetting(db, 'google.client', { clientId: 'gid', clientSecret: 'gsecret' })
  await setSetting(db, 'google.token', { refreshToken: 'r', accessToken: 'tok', expiresAt: Date.parse('2100-01-01'), scope })
  await setSetting(db, 'google.status', 'connected')
  await setSetting(db, 'source.immich', { baseUrl: 'http://immich.test', apiKey: 'k' })
  await contacts(db, gcontact('c1', 'Amani Test', { etag: 'etag-1', phoneNumbers: PHONE1 }))
  const p = await insertPerson(db, { name: 'Amani Test', contactResource: 'people/c1', immichPersonId: 'i1' })
  return { db, p }
}
const body = (f: ReturnType<typeof fakeFetch>, i = 0) => JSON.parse(String(f.calls[i].init?.body ?? '{}')) as Record<string, unknown>
const local = async (db: Db, id: number) => (await getPerson(db, id))!.local as Record<string, { state: string; value: unknown }>

test('a phone edit with sendToContacts sends only phoneNumbers with the etag and stores Google\'s answer', async () => {
  const { db, p } = await setup()
  const fetch = fakeFetch({ ':updateContact': { ...gcontact('c1', 'Amani Test'), etag: 'etag-2', phoneNumbers: PHONE2 } })
  const r = await applyEdit(db, p.id, { field: 'phone', value: PHONE2, sendToContacts: true }, { fetch, now })
  expect(r).toEqual({ ok: true, contacts: 'sent' })
  expect(fetch.calls).toHaveLength(1)
  const url = new URL(fetch.calls[0].url)
  expect(url.pathname).toBe('/v1/people/c1:updateContact')
  expect(url.searchParams.get('updatePersonFields')).toBe('phoneNumbers')
  expect(fetch.calls[0].init?.method).toBe('PATCH')
  const sent = body(fetch)
  expect(sent).toEqual({ resourceName: 'people/c1', etag: 'etag-1', phoneNumbers: PHONE2 })
  expect((await contactByResource(db, 'people/c1'))!.etag).toBe('etag-2')
  expect(await local(db, p.id)).toEqual({})
  expect((await buildProfile(db, p.id, now()))!.fields.phone).toEqual({ value: PHONE2, mark: null, contactSays: null })
})

test('the same edit unticked is kept here, marked edited-here, nothing sent', async () => {
  const { db, p } = await setup()
  const fetch = fakeFetch({})
  expect(await applyEdit(db, p.id, { field: 'phone', value: PHONE2, sendToContacts: false }, { fetch, now })).toEqual({ ok: true, contacts: 'kept' })
  expect(fetch.calls).toHaveLength(0)
  const f = (await buildProfile(db, p.id, now()))!.fields.phone
  expect(f).toEqual({ value: PHONE2, mark: 'edited-here', contactSays: null })
  // Google changes the number later: the edit stays, and what Contacts says shows beside it.
  await contacts(db, gcontact('c1', 'Amani Test', { etag: 'etag-9', phoneNumbers: PHONE3 }))
  expect((await buildProfile(db, p.id, now()))!.fields.phone).toEqual({ value: PHONE2, mark: 'edited-here', contactSays: PHONE3 })
  // Use this: the override goes, the field follows Google again.
  await useContactsValue(db, p.id, 'phone')
  expect((await buildProfile(db, p.id, now()))!.fields.phone).toEqual({ value: PHONE3, mark: null, contactSays: null })
})

test('without sendToContacts the field\'s default from Settings decides', async () => {
  const { db, p } = await setup()
  await setSetting(db, 'people.sendDefaults', { notes: false })
  const fetch = fakeFetch({ ':updateContact': { ...gcontact('c1', 'Amani Test'), etag: 'etag-2' } })
  expect(await applyEdit(db, p.id, { field: 'notes', value: 'Likes tea' }, { fetch, now })).toMatchObject({ contacts: 'kept' })
  expect(await applyEdit(db, p.id, { field: 'email', value: [{ value: 'amani@example.com' }] }, { fetch, now })).toMatchObject({ contacts: 'sent' })
})

test('a name edit never touches Google unless sendToContacts is set', async () => {
  const { db, p } = await setup()
  const fetch = fakeFetch({})
  const r = await applyEdit(db, p.id, { field: 'name', value: 'Amani', renameInImmich: false }, { fetch, now })
  expect(r).toEqual({ ok: true, contacts: 'kept' })
  expect(fetch.calls).toHaveLength(0)
  expect(await getPerson(db, p.id)).toMatchObject({ name: 'Amani', nameEdited: true })
})

test('with it, only names is sent', async () => {
  const { db, p } = await setup()
  const fetch = fakeFetch({ ':updateContact': { ...gcontact('c1', 'Amani W. Test'), etag: 'etag-2' } })
  const r = await applyEdit(db, p.id, { field: 'name', value: 'Amani W. Test', sendToContacts: true, renameInImmich: false }, { fetch, now })
  expect(r).toEqual({ ok: true, contacts: 'sent' })
  expect(new URL(fetch.calls[0].url).searchParams.get('updatePersonFields')).toBe('names')
  expect(body(fetch)).toEqual({ resourceName: 'people/c1', etag: 'etag-1', names: [{ unstructuredName: 'Amani W. Test' }] })
  expect((await contactByResource(db, 'people/c1'))!.displayName).toBe('Amani W. Test')
})

test('etag mismatch: refetched, conflict with the new value, the old local value not kept, nothing overwritten', async () => {
  const { db, p } = await setup()
  await applyEdit(db, p.id, { field: 'phone', value: PHONE2, sendToContacts: false }, { fetch: fakeFetch({}), now })
  const fetch = fakeFetch({
    ':updateContact': { status: 400, body: { error: { code: 400, status: 'FAILED_PRECONDITION', message: 'Request person.etag is different than the current person.etag. Clear local cache and get the latest person.' } } },
    'people/c1?personFields': { ...gcontact('c1', 'Amani Test'), etag: 'etag-7', phoneNumbers: PHONE3 },
  })
  const r = await applyEdit(db, p.id, { field: 'phone', value: PHONE2, sendToContacts: true }, { fetch, now })
  expect(r).toEqual({ ok: true, contacts: 'conflict', contactNow: PHONE3 })
  // One refused write and one read: nothing was written over the phone's change.
  expect(fetch.calls.map(c => c.init?.method ?? 'GET')).toEqual(['PATCH', 'GET'])
  expect((await contactByResource(db, 'people/c1'))!.etag).toBe('etag-7')
  expect(await local(db, p.id)).toEqual({})
  expect((await buildProfile(db, p.id, now()))!.fields.phone.value).toEqual(PHONE3)
})

test('Google unreachable or no contacts permission: kept as unsent; resend sends it later', async () => {
  const { db, p } = await setup()
  const down = (async () => { throw new TypeError('fetch failed') }) as unknown as typeof fetch
  expect(await applyEdit(db, p.id, { field: 'phone', value: PHONE2, sendToContacts: true }, { fetch: down, now })).toEqual({ ok: true, contacts: 'failed' })
  expect((await buildProfile(db, p.id, now()))!.fields.phone).toEqual({ value: PHONE2, mark: 'not-sent', contactSays: null })

  // Send again, once Google answers.
  const fetch = fakeFetch({ ':updateContact': { ...gcontact('c1', 'Amani Test'), etag: 'etag-2', phoneNumbers: PHONE2 } })
  expect(await resendField(db, p.id, 'phone', { fetch, now })).toEqual({ ok: true, contacts: 'sent' })
  expect(body(fetch)).toMatchObject({ etag: 'etag-1', phoneNumbers: PHONE2 })
  expect(await local(db, p.id)).toEqual({})
})

test('no contacts permission yet: nothing is fetched, the edit waits as unsent', async () => {
  const { db, p } = await setup('https://www.googleapis.com/auth/calendar.readonly')
  const fetch = fakeFetch({})
  expect(await applyEdit(db, p.id, { field: 'email', value: [{ value: 'amani@example.com' }], sendToContacts: true }, { fetch, now })).toEqual({ ok: true, contacts: 'failed' })
  expect(fetch.calls).toHaveLength(0)
  expect((await local(db, p.id)).email.state).toBe('unsent')
  await setSetting(db, 'google.status', 'reconnect-needed')
  expect(await applyEdit(db, p.id, { field: 'notes', value: 'x', sendToContacts: true }, { fetch, now })).toMatchObject({ contacts: 'failed' })
})

test('a profile without a contact keeps every edit here', async () => {
  const { db } = await setup()
  const q = await insertPerson(db, { name: 'Chiku Example', immichPersonId: 'i5' })
  const fetch = fakeFetch({})
  expect(await applyEdit(db, q.id, { field: 'phone', value: PHONE3, sendToContacts: true }, { fetch, now })).toEqual({ ok: true, contacts: 'no-contact' })
  expect(fetch.calls).toHaveLength(0)
  expect((await buildProfile(db, q.id, now()))!.fields.phone).toMatchObject({ value: PHONE3, mark: 'edited-here' })
})

test('rename in Immich: PUT with the new name, then the people snapshot refreshes and the chip name changes', async () => {
  const { db, p } = await setup()
  await immichSnap(db, [{ id: 'i1', name: 'Amani Test' }])
  const fetch = fakeFetch({
    'immich.test/api/people/i1': { id: 'i1', name: 'Amani' },
    'immich.test/api/people?': { people: [{ id: 'i1', name: 'Amani', birthDate: null, isHidden: false }], hasNextPage: false },
  })
  const r = await applyEdit(db, p.id, { field: 'name', value: 'Amani', renameInImmich: true }, { fetch, now })
  expect(r).toEqual({ ok: true, contacts: 'kept', immich: 'renamed' })
  expect(fetch.calls[0].init?.method).toBe('PUT')
  expect(body(fetch)).toEqual({ name: 'Amani' })
  expect(fetch.calls[1].url).toContain('/api/people?')
  expect(await getSetting(db, 'immich.canRename')).toBe(true)
  const { immichPeople } = await import('../../server/people/store')
  expect((await immichPeople(db))[0].name).toBe('Amani')
})

test('Immich 403: dashboard name saved, immich refused, canRename false, no retry', async () => {
  const { db, p } = await setup()
  const fetch = fakeFetch({ 'immich.test/api/people/i1': { status: 403, body: { message: 'Missing required permission: person.update' } } })
  const r = await applyEdit(db, p.id, { field: 'name', value: 'Amani', renameInImmich: true }, { fetch, now })
  expect(r).toEqual({ ok: true, contacts: 'kept', immich: 'refused' })
  expect(fetch.calls).toHaveLength(1)
  expect((await getPerson(db, p.id))!.name).toBe('Amani')
  expect(await getSetting(db, 'immich.canRename')).toBe(false)
})

test('relation to me and typed age are dashboard-only', async () => {
  const { db, p } = await setup()
  const fetch = fakeFetch({})
  expect(await applyEdit(db, p.id, { field: 'relationToMe', value: 'cousin' }, { fetch, now })).toEqual({ ok: true, contacts: 'kept' })
  expect(await applyEdit(db, p.id, { field: 'age', value: { age: 34 } }, { fetch, now })).toEqual({ ok: true, contacts: 'kept' })
  expect(fetch.calls).toHaveLength(0)
  expect(await getPerson(db, p.id)).toMatchObject({ relationToMe: 'cousin', ageTyped: 34, ageTypedAt: now() })
  await applyEdit(db, p.id, { field: 'age', value: null }, { fetch, now })
  expect(await getPerson(db, p.id)).toMatchObject({ ageTyped: null, ageTypedAt: null })
})

test('a picked photo becomes the face; sent, it goes to Google as the Immich preview', async () => {
  const { db, p } = await setup()
  const sharp = (await import('sharp')).default
  const jpeg = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#888' } }).jpeg().toBuffer()
  const asset = '00000000-0000-4000-8000-0000000000aa'
  const routes: Record<string, unknown> = { ':updateContactPhoto': { person: { ...gcontact('c1', 'Amani Test'), etag: 'etag-3', photos: [{ url: 'https://lh3.googleusercontent.com/new' }] } } }
  const google = fakeFetch(routes)
  const fetch = (async (url: string, init?: RequestInit) => url.includes('/thumbnail?size=preview')
    ? new Response(new Uint8Array(jpeg), { headers: { 'content-type': 'image/jpeg' } })
    : google(url, init)) as unknown as typeof globalThis.fetch
  const r = await applyEdit(db, p.id, { field: 'photo', value: { kind: 'immich-asset', id: asset }, sendToContacts: true }, { fetch, now })
  expect(r).toEqual({ ok: true, contacts: 'sent' })
  expect((await getPerson(db, p.id))!.photo).toEqual({ kind: 'immich-asset', id: asset })
  const sent = body(google)
  const meta = await sharp(Buffer.from(String(sent.photoBytes), 'base64')).metadata()
  expect([meta.format, meta.width, meta.height]).toEqual(['jpeg', 30, 30])
  expect((await contactByResource(db, 'people/c1'))!.etag).toBe('etag-3')
})

test('naming a face group creates a profile and renames in Immich', async () => {
  const { db } = await setup()
  await immichSnap(db, [{ id: 'u1', name: '' }])
  const fetch = fakeFetch({
    'immich.test/api/people/u1': { id: 'u1', name: 'Baraka Sample' },
    'immich.test/api/people?': { people: [{ id: 'u1', name: 'Baraka Sample', birthDate: null, isHidden: false }], hasNextPage: false },
  })
  const r = await createPerson(db, { immichId: 'u1', name: 'Baraka Sample' }, { fetch, now })
  expect(r).toMatchObject({ immich: 'renamed' })
  expect(await getPerson(db, r.id)).toMatchObject({ name: 'Baraka Sample', immichPersonId: 'u1' })
  expect(body(fetch)).toEqual({ name: 'Baraka Sample' })
})

test('attaching a face group to a contact names it after the contact in Immich', async () => {
  const { db } = await setup()
  await contacts(db, gcontact('c2', 'Baraka Sample'))
  const fetch = fakeFetch({
    'immich.test/api/people/u2': { id: 'u2', name: 'Baraka Sample' },
    'immich.test/api/people?': { people: [], hasNextPage: false },
  })
  const r = await createPerson(db, { immichId: 'u2', contact: 'people/c2' }, { fetch, now })
  expect(await getPerson(db, r.id)).toMatchObject({ name: 'Baraka Sample', immichPersonId: 'u2', contactResource: 'people/c2' })
  expect(body(fetch)).toEqual({ name: 'Baraka Sample' })
})

test('adding a contact makes a profile; one that already has a profile is 409', async () => {
  const { db, p } = await setup()
  await contacts(db, gcontact('c2', 'Baraka Sample'))
  const fetch = fakeFetch({})
  const r = await createPerson(db, { contact: 'people/c2' }, { fetch, now })
  expect(await getPerson(db, r.id)).toMatchObject({ name: 'Baraka Sample', contactResource: 'people/c2', immichPersonId: null })
  await expect(createPerson(db, { contact: 'people/c1' }, { fetch, now })).rejects.toMatchObject({ status: 409 })
  await expect(createPerson(db, { immichId: 'i1', name: 'X' }, { fetch, now })).rejects.toMatchObject({ status: 409 })
  await expect(createPerson(db, { contact: 'people/none' }, { fetch, now })).rejects.toMatchObject({ status: 404 })
  // A removed profile comes back when its contact is added again.
  await hidePerson(db, p.id, now())
  expect((await createPerson(db, { contact: 'people/c1' }, { fetch, now })).id).toBe(p.id)
  expect((await getPerson(db, p.id))!.hiddenAt).toBeNull()
  expect(fetch.calls).toHaveLength(0)
})

test('hide keeps Google and Immich untouched', async () => {
  const { db, p } = await setup()
  const before = await contactByResource(db, 'people/c1')
  await hidePerson(db, p.id, now())
  expect((await getPerson(db, p.id))!.hiddenAt).toEqual(now())
  expect(await contactByResource(db, 'people/c1')).toEqual(before)
  expect(await buildProfile(db, p.id, now())).toBeNull()
})

describe('review fixes', () => {
  test('(#1) a sync while the form was open: the form\'s etag is stale, so it\'s a conflict and nothing is sent', async () => {
    const { db, p } = await setup()
    // Opened with etag-1; the phone changed the number and a sync stored it.
    await contacts(db, gcontact('c1', 'Amani Test', { etag: 'etag-2', phoneNumbers: PHONE3 }))
    const fetch = fakeFetch({})
    const r = await applyEdit(db, p.id, { field: 'phone', value: PHONE2, sendToContacts: true, etag: 'etag-1' }, { fetch, now })
    expect(r).toEqual({ ok: true, contacts: 'conflict', contactNow: PHONE3 })
    expect(fetch.calls).toHaveLength(0)
    expect(await local(db, p.id)).toEqual({})
    // Saved again from the reloaded form (etag-2): it goes, with that etag.
    const ok = fakeFetch({ ':updateContact': { ...gcontact('c1', 'Amani Test'), etag: 'etag-3', phoneNumbers: PHONE2 } })
    expect(await applyEdit(db, p.id, { field: 'phone', value: PHONE2, sendToContacts: true, etag: 'etag-2' }, { fetch: ok, now })).toEqual({ ok: true, contacts: 'sent' })
    expect(body(ok)).toMatchObject({ etag: 'etag-2' })
  })

  test('(#1) a stale etag on an edit kept here is fine: nothing goes to Google', async () => {
    const { db, p } = await setup()
    await contacts(db, gcontact('c1', 'Amani Test', { etag: 'etag-2', phoneNumbers: PHONE3 }))
    expect(await applyEdit(db, p.id, { field: 'notes', value: 'Likes tea', sendToContacts: false, etag: 'etag-1' }, { fetch: fakeFetch({}), now })).toEqual({ ok: true, contacts: 'kept' })
  })

  test('(#1) Send again after the contact changed in Google: conflict, and the value stays here as Edited here', async () => {
    const { db, p } = await setup()
    const down = (async () => { throw new TypeError('fetch failed') }) as unknown as typeof fetch
    await applyEdit(db, p.id, { field: 'phone', value: PHONE2, sendToContacts: true }, { fetch: down, now })
    await contacts(db, gcontact('c1', 'Amani Test', { etag: 'etag-2', phoneNumbers: PHONE3 }))
    const fetch = fakeFetch({})
    expect(await resendField(db, p.id, 'phone', { fetch, now })).toEqual({ ok: true, contacts: 'conflict', contactNow: PHONE3 })
    expect(fetch.calls).toHaveLength(0)
    expect((await buildProfile(db, p.id, now()))!.fields.phone).toEqual({ value: PHONE2, mark: 'edited-here', contactSays: PHONE3 })
  })

  test('(#1) the profile carries the contact\'s etag for the form', async () => {
    const { db, p } = await setup()
    expect((await buildProfile(db, p.id, now()))!.etag).toBe('etag-1')
    const q = await insertPerson(db, { name: 'Chiku Example' })
    expect((await buildProfile(db, q.id, now()))!.etag).toBeNull()
  })

  test('(#3) a later name edit that isn\'t sent drops the unsent one, so Send again can\'t push an old name', async () => {
    const { db, p } = await setup()
    const down = (async () => { throw new TypeError('fetch failed') }) as unknown as typeof fetch
    expect(await applyEdit(db, p.id, { field: 'name', value: 'Amani A.', sendToContacts: true }, { fetch: down, now })).toMatchObject({ contacts: 'failed' })
    expect((await buildProfile(db, p.id, now()))!.unsent.name).toBe(true)
    await applyEdit(db, p.id, { field: 'name', value: 'Amani B.', sendToContacts: false }, { fetch: fakeFetch({}), now })
    expect((await buildProfile(db, p.id, now()))!.unsent.name).toBe(false)
    await expect(resendField(db, p.id, 'name', { fetch: fakeFetch({}), now })).rejects.toMatchObject({ status: 404 })
  })

  test('(#6) editing a list sends Google\'s own entries back unchanged for the ones that weren\'t changed', async () => {
    const { db, p } = await setup()
    const home = { formattedValue: '1 Example Road, Nairobi', streetAddress: '1 Example Road', city: 'Nairobi', type: 'home', metadata: { primary: true } }
    await contacts(db, gcontact('c1', 'Amani Test', { etag: 'etag-1', addresses: [home], emailAddresses: [{ value: 'amani@example.com', displayName: 'Amani', type: 'home' } as never] }))
    const fetch = fakeFetch({ ':updateContact': { ...gcontact('c1', 'Amani Test'), etag: 'etag-2' } })
    await applyEdit(db, p.id, { field: 'address', value: [{ formatted: '1 Example Road, Nairobi', type: 'home' }, { formatted: '2 Example Lane' }], sendToContacts: true }, { fetch, now })
    expect(body(fetch).addresses).toEqual([
      { formattedValue: '1 Example Road, Nairobi', streetAddress: '1 Example Road', city: 'Nairobi', type: 'home' },
      { formattedValue: '2 Example Lane' },
    ])
  })

  test('(#5) naming a face group with the name of a profile that exists is refused: merge them in Immich', async () => {
    const { db } = await setup()
    await immichSnap(db, [{ id: 'u1', name: '' }])
    const fetch = fakeFetch({})
    const err = await createPerson(db, { immichId: 'u1', name: 'amani  test' }, { fetch, now }).catch(e => e as { status: number; message: string })
    expect(err).toMatchObject({ status: 409 })
    expect(err.message).toContain('Immich')
    expect(fetch.calls).toHaveLength(0)
  })
})

describe('photo picks', () => {
  const pick = async (value: unknown) => {
    const { db, p } = await setup()
    await applyEdit(db, p.id, { field: 'photo', value, sendToContacts: false }, { fetch: fakeFetch({}), now })
    return (await getPerson(db, p.id))!.photo
  }

  test('a crop is stored with the photo', async () => {
    const value = { kind: 'immich-asset', id: 'a-1', crop: { x: 0.1, y: 0.2, w: 0.5 } }
    expect(await pick(value)).toEqual(value)
  })

  test('the contact\'s own photo can be the pick', async () => {
    expect(await pick({ kind: 'google-contact', id: 'c1' })).toEqual({ kind: 'google-contact', id: 'c1' })
  })

  test('(I-2) the contact\'s own photo is never sent back to Google, so its crop is never applied twice', async () => {
    const { db, p } = await setup()
    const fetch = fakeFetch({})
    const value = { kind: 'google-contact', id: 'c1', crop: { x: 0.25, y: 0.25, w: 0.5 } }
    const r = await applyEdit(db, p.id, { field: 'photo', value, sendToContacts: true }, { fetch, now })
    expect(r).toEqual({ ok: true, contacts: 'kept' })
    expect(fetch.calls).toHaveLength(0)
    expect((await getPerson(db, p.id))!.photo).toEqual(value)
  })

  test.each([
    ['too small', { kind: 'immich-asset', id: 'a-1', crop: { x: 0, y: 0, w: 0.01 } }],
    ['off the left', { kind: 'immich-asset', id: 'a-1', crop: { x: -0.1, y: 0, w: 0.5 } }],
    ['past the right', { kind: 'immich-asset', id: 'a-1', crop: { x: 0.7, y: 0, w: 0.5 } }],
    ['a resource name', { kind: 'google-contact', id: 'people/c1' }],
  ])('a bad pick is refused: %s', async (_, value) => {
    const { db, p } = await setup()
    await expect(applyEdit(db, p.id, { field: 'photo', value }, { fetch: fakeFetch({}), now })).rejects.toMatchObject({ status: 400 })
  })
})
