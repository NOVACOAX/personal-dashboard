import { eq } from 'drizzle-orm'
import type { Db } from '../../server/db/client'
import { contact, personRelation } from '../../server/db/schema'
import { linkContact, linkPreview, unlinkContact } from '../../server/people/link'
import { buildProfile } from '../../server/people/profile'
import { reconcilePeople } from '../../server/people/reconcile'
import { getPerson, insertPerson } from '../../server/people/store'
import { listSuggestions } from '../../server/people/suggestions'
import { setSetting } from '../../server/settings/store'
import { createTestDb } from '../helpers/db'
import { fakeFetch } from '../helpers/fetch'
import { contacts, gcontact, immichSnap } from '../helpers/people'

const now = () => new Date('2026-12-04T09:00:00Z')
const BOTH = 'https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/contacts'
const PHONE1 = [{ value: '+254 700 000 001', type: 'mobile' }]
const PHONE2 = [{ value: '+254 700 000 002', type: 'mobile' }]
const EMAIL = [{ value: 'amani@example.com' }]
const local = (value: unknown) => ({ value, editedAt: '2026-11-01T00:00:00Z', base: null, state: 'local' as const })

/** A face profile with its own phone and notes, and a contact of a slightly different name with another phone, an email and a photo. */
async function setup() {
  const db = await createTestDb()
  await setSetting(db, 'google.client', { clientId: 'gid', clientSecret: 'gsecret' })
  await setSetting(db, 'google.token', { refreshToken: 'r', accessToken: 'tok', expiresAt: Date.parse('2100-01-01'), scope: BOTH })
  await setSetting(db, 'google.status', 'connected')
  await setSetting(db, 'source.immich', { baseUrl: 'http://immich.test', apiKey: 'k' })
  await contacts(db, gcontact('c1', 'Amani W. Test', {
    etag: 'etag-1', phoneNumbers: PHONE2, emailAddresses: EMAIL,
    photos: [{ url: 'https://lh3.googleusercontent.com/a/x', default: false }],
  } as never))
  const p = await insertPerson(db, { name: 'Amani Test', immichPersonId: 'i1', local: { phone: local(PHONE1), notes: local('Met at school') } })
  return { db, p }
}
const deps = (fetch = fakeFetch({})) => ({ fetch, now })

describe('preview', () => {
  test('rows for what clashes, a line for what comes over and what stays', async () => {
    const { db, p } = await setup()
    const pv = await linkPreview(db, p.id, 'people/c1')
    expect(pv.rows).toEqual([
      { field: 'name', profile: 'Amani Test', contact: 'Amani W. Test', canBoth: false },
      { field: 'photo', profile: '/api/images/immich-person/i1', contact: '/api/images/google-contact/c1', canBoth: false },
      { field: 'phone', profile: PHONE1, contact: PHONE2, canBoth: true },
    ])
    expect(pv.comes).toEqual(['email'])
    expect(pv.stays).toEqual(['notes'])
  })

  test('nothing to choose when everything agrees', async () => {
    const db = await createTestDb()
    await contacts(db, gcontact('c2', 'Baraka Sample', { phoneNumbers: PHONE2 }))
    const p = await insertPerson(db, { name: 'Baraka Sample', immichPersonId: 'i2', local: { phone: local(PHONE2) } })
    const pv = await linkPreview(db, p.id, 'people/c2')
    expect(pv.rows).toEqual([])
    expect(pv.comes).toEqual([])
    await linkContact(db, p.id, { contact: 'people/c2', keep: {}, writeToGoogle: false, renameInImmich: false }, deps())
    expect((await getPerson(db, p.id))!).toMatchObject({ contactResource: 'people/c2', local: {} })
  })
})

describe('link', () => {
  test('keeping the contact\'s side follows the contact; what only the profile has stays here', async () => {
    const { db, p } = await setup()
    const fetch = fakeFetch({})
    await linkContact(db, p.id, { contact: 'people/c1', keep: {}, writeToGoogle: false, renameInImmich: false }, deps(fetch))
    const after = (await getPerson(db, p.id))!
    expect(after).toMatchObject({ contactResource: 'people/c1', name: 'Amani W. Test', nameEdited: false, photo: { kind: 'google-contact', id: 'c1' } })
    const prof = (await buildProfile(db, p.id, now()))!
    expect(prof.fields.phone).toEqual({ value: PHONE2, mark: null, contactSays: null })
    expect(prof.fields.email.value).toEqual(EMAIL)
    expect(prof.fields.notes).toMatchObject({ value: 'Met at school', mark: 'edited-here' })
    expect(fetch.calls).toHaveLength(0)
  })

  test('keeping the profile\'s side marks it Edited here, against the contact\'s value, and sends nothing', async () => {
    const { db, p } = await setup()
    const fetch = fakeFetch({})
    await linkContact(db, p.id, { contact: 'people/c1', keep: { phone: 'profile', name: 'profile', photo: 'profile' }, writeToGoogle: false, renameInImmich: false }, deps(fetch))
    const after = (await getPerson(db, p.id))!
    expect(after).toMatchObject({ name: 'Amani Test', nameEdited: true, photo: null })
    expect((after.local as Record<string, unknown>).phone).toMatchObject({ value: PHONE1, base: PHONE2, state: 'local' })
    expect(fetch.calls).toHaveLength(0)
  })

  test('the Google tick writes only the rows kept from People, one field each', async () => {
    const { db, p } = await setup()
    const fetch = fakeFetch({ ':updateContact': { ...gcontact('c1', 'Amani W. Test'), etag: 'etag-2', phoneNumbers: PHONE1, emailAddresses: EMAIL } })
    const r = await linkContact(db, p.id, { contact: 'people/c1', keep: { phone: 'profile' }, writeToGoogle: true, renameInImmich: false }, deps(fetch))
    expect(r.fields).toEqual({ phone: 'sent' })
    expect(fetch.calls.filter(c => c.url.includes(':updateContact'))).toHaveLength(1)
    expect(new URL(fetch.calls.find(c => c.url.includes(':updateContact'))!.url).searchParams.get('updatePersonFields')).toBe('phoneNumbers')
    expect(fetch.calls.filter(c => c.init?.method === 'PATCH')).toHaveLength(1)
  })

  test('(I-1) a Google conflict on a kept value keeps it here as Edited here, against what Google says now', async () => {
    const { db, p } = await setup()
    const PHONE3 = [{ value: '+254 700 000 003', type: 'mobile' }]
    const fetch = fakeFetch({
      ':updateContact': { status: 400, body: { error: { code: 400, status: 'FAILED_PRECONDITION', message: 'Request person.etag is different than the current person.etag.' } } },
      'people/c1?personFields': { ...gcontact('c1', 'Amani W. Test'), etag: 'etag-9', phoneNumbers: PHONE3, emailAddresses: EMAIL },
    })
    const r = await linkContact(db, p.id, { contact: 'people/c1', keep: { phone: 'profile' }, writeToGoogle: true, renameInImmich: false }, deps(fetch))
    expect(r.fields).toEqual({ phone: 'conflict' })
    expect(((await getPerson(db, p.id))!.local as Record<string, unknown>).phone).toMatchObject({ value: PHONE1, base: PHONE2, state: 'local' })
    const prof = (await buildProfile(db, p.id, now()))!
    expect(prof.fields.phone).toMatchObject({ value: PHONE1, mark: 'edited-here', contactSays: PHONE3 })
  })

  test('Keep both joins the lists without repeats; only lists can be kept both', async () => {
    const { db, p } = await setup()
    await linkContact(db, p.id, { contact: 'people/c1', keep: { phone: 'both' }, writeToGoogle: false, renameInImmich: false }, deps())
    expect(((await getPerson(db, p.id))!.local as Record<string, { value: unknown }>).phone.value).toEqual([...PHONE1, ...PHONE2])
    const again = await setup()
    await expect(linkContact(again.db, again.p.id, { contact: 'people/c1', keep: { name: 'both' }, writeToGoogle: false, renameInImmich: false }, deps()))
      .rejects.toMatchObject({ status: 400 })
  })

  test('a contact on another face\'s profile is refused', async () => {
    const { db, p } = await setup()
    await insertPerson(db, { name: 'Other Face', immichPersonId: 'i9', contactResource: 'people/c1' })
    await expect(linkPreview(db, p.id, 'people/c1')).rejects.toMatchObject({ status: 409 })
    await expect(linkContact(db, p.id, { contact: 'people/c1', keep: {}, writeToGoogle: false, renameInImmich: false }, deps())).rejects.toMatchObject({ status: 409 })
  })

  test('a contact-only profile of that contact is folded in: its edits, relations and To you come over', async () => {
    const { db, p } = await setup()
    const holder = await insertPerson(db, { name: 'Amani W. Test', contactResource: 'people/c1', relationToMe: 'cousin', local: { notes: local('From the contact profile') } })
    const friend = await insertPerson(db, { name: 'Baraka Sample' })
    await db.insert(personRelation).values({ aId: holder.id, bId: friend.id, aWord: 'friend', bWord: 'friend' })
    const pv = await linkPreview(db, p.id, 'people/c1')
    expect(pv.rows.find(r => r.field === 'notes')).toMatchObject({ profile: 'Met at school', contact: 'From the contact profile' })
    expect(pv.fillIns).toEqual(['Their people (1)', 'To you: cousin'])
    await linkContact(db, p.id, { contact: 'people/c1', keep: {}, writeToGoogle: false, renameInImmich: false }, deps())
    expect(await getPerson(db, holder.id)).toBeNull()
    const after = (await getPerson(db, p.id))!
    expect(after.relationToMe).toBe('cousin')
    expect((after.local as Record<string, { value: unknown }>).notes.value).toBe('From the contact profile')
    const rels = await db.select().from(personRelation).where(eq(personRelation.bId, friend.id))
    expect(rels.map(r => r.aId)).toEqual([p.id])
  })

  test('(M-1) a contact-only profile whose contact was deleted can be linked to another contact', async () => {
    const { db } = await setup()
    await contacts(db, gcontact('c9', 'Baraka Sample', { phoneNumbers: PHONE1 }))
    await db.update(contact).set({ deletedAt: new Date() }).where(eq(contact.resourceName, 'people/c9'))
    const p = await insertPerson(db, { name: 'Baraka Sample', contactResource: 'people/c9' })
    expect((await buildProfile(db, p.id, now()))!.links.contact).toBe('deleted')
    const pv = await linkPreview(db, p.id, 'people/c1')
    expect(pv.rows.find(r => r.field === 'photo')).toBeUndefined()
    await linkContact(db, p.id, { contact: 'people/c1', keep: {}, writeToGoogle: false, renameInImmich: false }, deps())
    expect((await buildProfile(db, p.id, now()))!.links.contact).toBe('linked')
  })

  test('a contact held by a removed profile is taken from it; that one stays removed', async () => {
    const { db, p } = await setup()
    const removed = await insertPerson(db, { name: 'Old', contactResource: 'people/c1', hiddenAt: new Date() })
    await linkContact(db, p.id, { contact: 'people/c1', keep: {}, writeToGoogle: false, renameInImmich: false }, deps())
    expect((await getPerson(db, p.id))!.contactResource).toBe('people/c1')
    expect(await getPerson(db, removed.id)).toMatchObject({ contactResource: null, hiddenAt: expect.any(Date) })
  })

  test('Immich is only renamed when asked', async () => {
    const { db, p } = await setup()
    await immichSnap(db, [{ id: 'i1', name: 'Amani Test' }])
    const fetch = fakeFetch({})
    await linkContact(db, p.id, { contact: 'people/c1', keep: { name: 'contact' }, writeToGoogle: false, renameInImmich: false }, deps(fetch))
    expect(fetch.calls.filter(c => c.url.includes('immich.test'))).toHaveLength(0)
  })
})

describe('unlink', () => {
  test('the profile keeps what it showed, and the pair is never linked or suggested again', async () => {
    const db = await createTestDb()
    await contacts(db, gcontact('c1', 'Amani Test', { phoneNumbers: PHONE2 }))
    await immichSnap(db, [{ id: 'i1', name: 'Amani Test' }])
    const p = await insertPerson(db, { name: 'Amani Test', immichPersonId: 'i1', contactResource: 'people/c1', photo: { kind: 'google-contact', id: 'c1' } })
    await unlinkContact(db, p.id)
    const after = (await getPerson(db, p.id))!
    expect(after).toMatchObject({ contactResource: null, nameEdited: true, photo: null, notContacts: ['people/c1'] })
    expect((after.local as Record<string, unknown>).phone).toMatchObject({ value: PHONE2, base: null, state: 'local' })
    await reconcilePeople(db)
    expect((await getPerson(db, p.id))!.contactResource).toBeNull()
    expect((await listSuggestions(db)).filter(s => s.kind === 'link')).toEqual([])
  })

  test('a profile that is only the contact can\'t be unlinked', async () => {
    const db = await createTestDb()
    await contacts(db, gcontact('c1', 'Amani Test'))
    const p = await insertPerson(db, { name: 'Amani Test', contactResource: 'people/c1' })
    await expect(unlinkContact(db, p.id)).rejects.toMatchObject({ status: 400 })
  })
})
