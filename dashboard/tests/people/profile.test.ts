import { eq } from 'drizzle-orm'
import { contact, personRelation } from '../../server/db/schema'
import { buildProfile } from '../../server/people/profile'
import { insertPerson } from '../../server/people/store'
import { createTestDb } from '../helpers/db'
import { contacts, gcontact, meeting, photo } from '../helpers/people'

const now = new Date('2026-12-04T09:00:00Z')

test('together counts photos with their Immich id, first and last, newest 12, per year', async () => {
  const db = await createTestDb()
  const p = await insertPerson(db, { name: 'Amani Test', immichPersonId: 'i1' })
  const first = await photo(db, '2014-06-10T10:00:00Z', ['i1'])
  const ids: string[] = []
  for (let i = 1; i <= 14; i++) ids.push(await photo(db, `2026-${String(Math.ceil(i / 2)).padStart(2, '0')}-${String(10 + (i % 2)).padStart(2, '0')}T10:00:00Z`, ['i1', 'i2']))
  await photo(db, '2026-11-01T10:00:00Z', ['i2'])
  const prof = (await buildProfile(db, p.id, now))!
  expect(prof.together).toMatchObject({ photos: 15, first: '2014-06-10T10:00:00.000Z', last: '2026-07-11T10:00:00.000Z' })
  expect(prof.together!.recent).toHaveLength(12)
  expect(prof.together!.recent[0]).toBe(ids[12]) // i = 13: 11 Jul, the newest
  expect(prof.together!.recent).not.toContain(first)
  expect(prof.together!.perYear).toEqual([{ year: 2014, photos: 1 }, { year: 2026, photos: 14 }])
})

test('a profile without an Immich person has no Together', async () => {
  const db = await createTestDb()
  const p = await insertPerson(db, { name: 'Amani Test' })
  expect((await buildProfile(db, p.id, now))!.together).toBeNull()
})

test('seen lists past calendar events where a guest is one of their emails and places from photos together', async () => {
  const db = await createTestDb()
  await contacts(db, gcontact('c1', 'Amani Test', { emailAddresses: [{ value: 'Amani@Example.com' }] }))
  const p = await insertPerson(db, { name: 'Amani Test', contactResource: 'people/c1', immichPersonId: 'i1' })
  await meeting(db, '2026-11-01T10:00:00Z', 'Lunch', ['amani@example.com', 'other@example.com'])
  await meeting(db, '2026-11-20T10:00:00Z', 'Dinner', ['amani@example.com'])
  await meeting(db, '2026-12-20T10:00:00Z', 'Future party', ['amani@example.com'])
  await meeting(db, '2026-11-21T10:00:00Z', 'Not with them', ['other@example.com'])
  for (let i = 0; i < 3; i++) await photo(db, `2026-0${i + 1}-01T10:00:00Z`, ['i1'], { city: 'Nairobi', country: 'Kenya' })
  await photo(db, '2026-05-01T10:00:00Z', ['i1'], { city: 'Kampala', country: 'Uganda' })
  await photo(db, '2026-05-02T10:00:00Z', ['i1'])
  await photo(db, '2026-05-03T10:00:00Z', ['i9'], { city: 'Mombasa', country: 'Kenya' })
  const prof = (await buildProfile(db, p.id, now))!
  expect(prof.seen.events.map(e => e.title)).toEqual(['Dinner', 'Lunch'])
  expect(prof.seen.places).toEqual([
    { key: encodeURIComponent('Nairobi|Kenya'), place: 'Nairobi', photos: 3 },
    { key: encodeURIComponent('Kampala|Uganda'), place: 'Kampala, Uganda', photos: 1 },
  ])
})

test('a profile\'s fields come from the contact, with the age from a full birthday', async () => {
  const db = await createTestDb()
  await contacts(db, gcontact('c1', 'Amani Test', {
    phoneNumbers: [{ value: '+254 700 000 001', type: 'mobile' }],
    birthdays: [{ date: { year: 1990, month: 3, day: 12 } }],
    biographies: [{ value: 'Met at school' }],
  }))
  const p = await insertPerson(db, { name: 'Amani Test', contactResource: 'people/c1', relationToMe: 'friend' })
  const prof = (await buildProfile(db, p.id, now))!
  expect(prof).toMatchObject({
    id: p.id, name: 'Amani Test', nameEdited: false, relationToMe: 'friend',
    age: { age: 36, approx: false }, birthday: { year: 1990, month: 3, day: 12 },
    links: { contact: 'linked', immich: false },
  })
  expect(prof.fields.phone).toEqual({ value: [{ value: '+254 700 000 001', type: 'mobile' }], mark: null, contactSays: null })
  expect(prof.fields.notes.value).toBe('Met at school')
  expect(prof.fields.email.value).toEqual([])
})

test('a profile whose contact was deleted shows links.contact \'deleted\' and keeps its fields', async () => {
  const db = await createTestDb()
  await contacts(db, gcontact('c1', 'Amani Test', { phoneNumbers: [{ value: '+254 700 000 001' }], emailAddresses: [{ value: 'amani@example.com' }] }))
  const p = await insertPerson(db, {
    name: 'Amani Test', contactResource: 'people/c1',
    local: { phone: { value: [{ value: '+254 700 000 005' }], editedAt: '2026-12-01T00:00:00Z', base: [{ value: '+254 700 000 001' }], state: 'local' } },
  })
  await db.update(contact).set({ deletedAt: new Date() }).where(eq(contact.resourceName, 'people/c1'))
  const prof = (await buildProfile(db, p.id, now))!
  expect(prof.links.contact).toBe('deleted')
  expect(prof.name).toBe('Amani Test')
  // Only what was kept on the dashboard remains; Google's copy no longer counts.
  expect(prof.fields.phone).toEqual({ value: [{ value: '+254 700 000 005' }], mark: 'edited-here', contactSays: null })
  expect(prof.fields.email.value).toEqual([])
})

test('relations show what the other person is to this one, from both sides', async () => {
  const db = await createTestDb()
  const jane = await insertPerson(db, { name: 'Jane Example' })
  const mary = await insertPerson(db, { name: 'Mary Example' })
  // Mary (A) is Jane's (B) mother.
  await db.insert(personRelation).values({ aId: mary.id, bId: jane.id, aWord: 'mother', bWord: 'daughter' })
  const onJane = (await buildProfile(db, jane.id, now))!.relations
  const onMary = (await buildProfile(db, mary.id, now))!.relations
  expect(onJane).toEqual([{ id: expect.any(Number), otherId: mary.id, otherName: 'Mary Example', word: 'mother' }])
  expect(onMary).toEqual([{ id: expect.any(Number), otherId: jane.id, otherName: 'Jane Example', word: 'daughter' }])
})

test('a typed age shows as approximate; a missing or hidden profile is null', async () => {
  const db = await createTestDb()
  const p = await insertPerson(db, { name: 'Amani Test', ageTyped: 34, ageTypedAt: new Date('2026-03-10T11:00:00Z') })
  expect((await buildProfile(db, p.id, now))!.age).toEqual({ age: 34, approx: true })
  expect(await buildProfile(db, 999, now)).toBeNull()
  const h = await insertPerson(db, { name: 'Gone', hiddenAt: new Date() })
  expect(await buildProfile(db, h.id, now)).toBeNull()
})

test('a profile carries the contact\'s Google gender (for relation words), or null', async () => {
  const db = await createTestDb()
  await contacts(db, gcontact('c1', 'Amani Test', { genders: [{ value: 'female' }] }), gcontact('c2', 'Baraka Sample'))
  const a = await insertPerson(db, { name: 'Amani Test', contactResource: 'people/c1' })
  const b = await insertPerson(db, { name: 'Baraka Sample', contactResource: 'people/c2' })
  const c = await insertPerson(db, { name: 'Chiku Example' })
  expect((await buildProfile(db, a.id, now))!.gender).toBe('female')
  expect((await buildProfile(db, b.id, now))!.gender).toBeNull()
  expect((await buildProfile(db, c.id, now))!.gender).toBeNull()
})

test('a name or photo that failed to reach Contacts shows as unsent', async () => {
  const db = await createTestDb()
  const at = '2026-12-01T00:00:00Z'
  const a = await insertPerson(db, {
    name: 'Amani T.', nameEdited: true,
    local: { name: { value: 'Amani T.', editedAt: at, base: 'Amani Test', state: 'unsent' }, photo: { value: { kind: 'immich-person', id: 'i1' }, editedAt: at, base: null, state: 'unsent' } },
  })
  const b = await insertPerson(db, { name: 'Baraka Sample' })
  expect((await buildProfile(db, a.id, now))!.unsent).toEqual({ name: true, photo: true })
  expect((await buildProfile(db, b.id, now))!.unsent).toEqual({ name: false, photo: false })
})

test('photos together per month, in Nairobi days', async () => {
  const db = await createTestDb()
  const p = await insertPerson(db, { name: 'Amani Test', immichPersonId: 'i1' })
  await photo(db, '2026-01-10T10:00:00Z', ['i1'])
  await photo(db, '2026-01-31T22:30:00Z', ['i1']) // 1 Feb in Nairobi
  await photo(db, '2026-03-05T10:00:00Z', ['i1'])
  await photo(db, '2026-03-06T10:00:00Z', ['i1'])
  expect((await buildProfile(db, p.id, now))!.together!.perMonth).toEqual([
    { month: '2026-01', photos: 1 }, { month: '2026-02', photos: 1 }, { month: '2026-03', photos: 2 },
  ])
})

test('contactPhoto: the linked contact\'s own photo id; none for a letter avatar or no contact', async () => {
  const db = await createTestDb()
  await contacts(db,
    gcontact('c1', 'Amani Test', { photos: [{ url: 'https://lh3.googleusercontent.com/a/x', default: false }] } as never),
    gcontact('c2', 'Baraka Sample', { photos: [{ url: 'https://lh3.googleusercontent.com/a/y', default: true }] } as never))
  const a = await insertPerson(db, { name: 'Amani Test', contactResource: 'people/c1' })
  const b = await insertPerson(db, { name: 'Baraka Sample', contactResource: 'people/c2' })
  const c = await insertPerson(db, { name: 'Chiku Test', immichPersonId: 'i3' })
  expect((await buildProfile(db, a.id, now))!.contactPhoto).toBe('c1')
  expect((await buildProfile(db, b.id, now))!.contactPhoto).toBeNull()
  expect((await buildProfile(db, c.id, now))!.contactPhoto).toBeNull()
})

test('(M-6) photos by place: a place key that is not valid percent-encoding is matched as typed, not a server error', async () => {
  const { personPhotos } = await import('../../server/people/photos')
  const db = await createTestDb()
  await photo(db, '2026-05-01T10:00:00Z', ['i1'])
  await expect(personPhotos(db, 'i1', { place: '%E0%A4%A', offset: 0, limit: 60 }, 'Africa/Nairobi')).resolves.toEqual({ ids: [], total: 0 })
})
