import type { Db } from '../../server/db/client'
import { setSetting } from '../../server/settings/store'
import { insertPerson } from '../../server/people/store'
import { personRelation } from '../../server/db/schema'
import { createTestDb } from '../helpers/db'
import { contacts, gcontact, immichSnap, meeting, photo } from '../helpers/people'
import { callRoute, statusOf } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))

type ListRow = { id: number; name: string; relation: string | null; hasFace: boolean; lastSeenAt: string | null; photos: number; birthday: { year?: number; month: number; day: number } | null; isMe: boolean }
const list = (query: Record<string, string> = {}) =>
  callRoute<{ people: ListRow[] }>('../../server/api/persons/index.get.ts', { params: {}, query }).then(r => r.people)

beforeEach(async () => {
  db = await createTestDb()
  vi.useFakeTimers({ now: new Date('2026-12-04T09:00:00Z'), toFake: ['Date'] })
})
afterEach(() => { vi.useRealTimers() })

test('list sorted by last seen with nulls last, and A–Z', async () => {
  await contacts(db, gcontact('c2', 'Baraka Sample', { emailAddresses: [{ value: 'baraka@example.com' }] }))
  const a = await insertPerson(db, { name: 'Amani Test', immichPersonId: 'i1', relationToMe: 'friend' })
  const b = await insertPerson(db, { name: 'Baraka Sample', contactResource: 'people/c2' })
  const c = await insertPerson(db, { name: 'Chiku Example' })
  await insertPerson(db, { name: 'Removed', hiddenAt: new Date() })
  await photo(db, '2026-10-01T10:00:00Z', ['i1'])
  await meeting(db, '2026-11-01T10:00:00Z', 'Lunch', ['baraka@example.com'])
  await meeting(db, '2026-12-30T10:00:00Z', 'Future', ['baraka@example.com'])

  const seen = await list()
  expect(seen.map(p => p.name)).toEqual(['Baraka Sample', 'Amani Test', 'Chiku Example'])
  expect(seen[0]).toEqual({ id: b.id, name: 'Baraka Sample', relation: null, hasFace: false, lastSeenAt: '2026-11-01T10:00:00.000Z', photos: 0, birthday: null, isMe: false })
  expect(seen[1]).toMatchObject({ id: a.id, relation: 'friend', hasFace: true, lastSeenAt: '2026-10-01T10:00:00.000Z' })
  expect(seen[2]).toMatchObject({ id: c.id, lastSeenAt: null, hasFace: false })
  expect((await list({ sort: 'az' })).map(p => p.name)).toEqual(['Amani Test', 'Baraka Sample', 'Chiku Example'])
  expect((await list({ q: 'BAR' })).map(p => p.name)).toEqual(['Baraka Sample'])
})

test('contacts search leaves out contacts with a profile and deleted ones', async () => {
  await contacts(db,
    gcontact('c1', 'Amani Test', { phoneNumbers: [{ value: '+254 700 000 001' }] }),
    gcontact('c2', 'Amani Other', { emailAddresses: [{ value: 'other@example.com' }] }),
    gcontact('c3', 'Amani Gone'),
    gcontact('c4', 'Baraka Sample'))
  const { contact } = await import('../../server/db/schema')
  const { eq } = await import('drizzle-orm')
  await db.update(contact).set({ deletedAt: new Date() }).where(eq(contact.resourceName, 'people/c3'))
  await insertPerson(db, { name: 'Amani Test', contactResource: 'people/c1' })
  const res = await callRoute<{ contacts: { resourceName: string; name: string; detail: string }[]; total: number }>('../../server/api/persons/contacts.get.ts', { params: {}, query: { q: 'amani' } })
  expect(res.contacts).toEqual([{ resourceName: 'people/c2', name: 'Amani Other', detail: 'other@example.com' }])
  // How many contacts could be added at all, whatever the search (the section's count).
  expect(res.total).toBe(2)
})

test('inbox lists unnamed faces with at least 5 photos, not 4', async () => {
  await immichSnap(db, [{ id: 'u5', name: '' }, { id: 'u4', name: '' }, { id: 'u6h', name: '', isHidden: true }, { id: 'u7', name: '' }, { id: 'n1', name: 'Named One' }])
  for (let i = 0; i < 5; i++) await photo(db, `2026-01-0${i + 1}T10:00:00Z`, ['u5', 'u6h', 'n1'])
  for (let i = 0; i < 4; i++) await photo(db, `2026-02-0${i + 1}T10:00:00Z`, ['u4'])
  for (let i = 0; i < 7; i++) await photo(db, `2026-03-0${i + 1}T10:00:00Z`, ['u7'])
  const res = await callRoute<{ faces: { immichId: string; photos: number }[] }>('../../server/api/persons/inbox.get.ts', { params: {} })
  expect(res.faces).toEqual([{ immichId: 'u7', photos: 7 }, { immichId: 'u5', photos: 5 }])
})

test('inbox suggests ambiguous and near links, and Google relations between two profiles', async () => {
  await immichSnap(db, [{ id: 'i1', name: 'John Kamau' }, { id: 'i2', name: 'Amani' }])
  await contacts(db,
    gcontact('c1', 'John Kamau'), gcontact('c2', 'John Kamau'),
    gcontact('c3', 'Amani Test'),
    gcontact('c4', 'Jane Example', { genders: [{ value: 'female' }], relations: [{ person: 'Mary Example', type: 'mother' }] }),
    gcontact('c5', 'Mary Example'))
  const john = await insertPerson(db, { name: 'John Kamau', immichPersonId: 'i1' })
  const amani = await insertPerson(db, { name: 'Amani', immichPersonId: 'i2' })
  const jane = await insertPerson(db, { name: 'Jane Example', contactResource: 'people/c4' })
  const mary = await insertPerson(db, { name: 'Mary Example', contactResource: 'people/c5' })
  type S = { key: string; kind: string; text: string }
  const inbox = () => callRoute<{ suggestions: S[] }>('../../server/api/persons/inbox.get.ts', { params: {} }).then(r => r.suggestions)
  const keys = (await inbox()).map(s => s.key).sort()
  expect(keys).toEqual([
    `link:${amani.id}:people/c3`,
    `link:${john.id}:people/c1`,
    `link:${john.id}:people/c2`,
    `rel:${mary.id}:${jane.id}:parent`,
  ].sort())
  const rel = (await inbox()).find(s => s.kind === 'relation')!
  expect(rel.text).toContain('Mary Example')
  expect(rel).toMatchObject({ aWord: 'mother', bWord: 'daughter' })
  // Once the relation exists, the suggestion goes.
  await db.insert(personRelation).values({ aId: jane.id, bId: mary.id, aWord: 'daughter', bWord: 'mother' })
  expect((await inbox()).some(s => s.kind === 'relation')).toBe(false)
})

test('a dismissed suggestion stays dismissed', async () => {
  await immichSnap(db, [{ id: 'i1', name: 'John Kamau' }])
  await contacts(db, gcontact('c1', 'John Kamau'), gcontact('c2', 'John Kamau'))
  const john = await insertPerson(db, { name: 'John Kamau', immichPersonId: 'i1' })
  await setSetting(db, 'people.dismissed', [`link:${john.id}:people/c1`])
  const res = await callRoute<{ suggestions: { key: string }[] }>('../../server/api/persons/inbox.get.ts', { params: {} })
  expect(res.suggestions.map(s => s.key)).toEqual([`link:${john.id}:people/c2`])
})

test('a hidden profile is 404', async () => {
  const p = await insertPerson(db, { name: 'Gone', hiddenAt: new Date() })
  expect(await statusOf(callRoute('../../server/api/persons/[id].get.ts', { params: { id: String(p.id) } }))).toBe(404)
  expect(await statusOf(callRoute('../../server/api/persons/[id].get.ts', { params: { id: 'abc' } }))).toBe(400)
  const q = await insertPerson(db, { name: 'Here' })
  expect(await callRoute('../../server/api/persons/[id].get.ts', { params: { id: String(q.id) } })).toMatchObject({ id: q.id, name: 'Here' })
})

test('the face is the picked photo, else the Immich crop, else the contact photo, else none', async () => {
  const { facePath } = await import('../../server/people/profile')
  await contacts(db, gcontact('c1', 'Amani Test', { photos: [{ url: 'https://lh3.googleusercontent.com/a.jpg' }] }), gcontact('c2', 'B', { photos: [{ url: 'https://lh3.googleusercontent.com/d.jpg', default: true }] }))
  const asset = '00000000-0000-4000-8000-0000000000aa'
  expect(await facePath(db, await insertPerson(db, { name: 'A', immichPersonId: 'i1', contactResource: 'people/c1', photo: { kind: 'immich-asset', id: asset } }))).toBe(`/api/photos/${asset}/thumbnail`)
  expect(await facePath(db, await insertPerson(db, { name: 'B', immichPersonId: 'i2', photo: { kind: 'immich-person', id: 'i9' } }))).toBe('/api/images/immich-person/i9')
  expect(await facePath(db, await insertPerson(db, { name: 'C', immichPersonId: 'i3' }))).toBe('/api/images/immich-person/i3')
  const { person } = await import('../../server/db/schema')
  const { eq } = await import('drizzle-orm')
  await db.update(person).set({ contactResource: null }).where(eq(person.name, 'A'))
  expect(await facePath(db, await insertPerson(db, { name: 'D', contactResource: 'people/c1' }))).toBe('/api/images/google-contact/c1')
  expect(await facePath(db, await insertPerson(db, { name: 'E', contactResource: 'people/c2' }))).toBeNull()
  expect(await facePath(db, await insertPerson(db, { name: 'F' }))).toBeNull()
})

test('rows carry photos together, the effective birthday and you; sort by most photos', async () => {
  await contacts(db, gcontact('c1', 'Baraka Sample', { birthdays: [{ date: { year: 1990, month: 3, day: 12 } }] }))
  const a = await insertPerson(db, { name: 'Amani Test', immichPersonId: 'i1' })
  const b = await insertPerson(db, { name: 'Baraka Sample', contactResource: 'people/c1', immichPersonId: 'i2' })
  const c = await insertPerson(db, { name: 'Chiku Example', local: { birthday: { value: { month: 12, day: 9 }, editedAt: '2026-12-01T00:00:00Z', base: null, state: 'local' } } })
  await photo(db, '2026-10-01T10:00:00Z', ['i1', 'i2'])
  await photo(db, '2026-10-02T10:00:00Z', ['i1'])
  await setSetting(db, 'people.me', c.id)
  const rows = await list({ sort: 'photos' })
  expect(rows.map(r => [r.name, r.photos])).toEqual([['Amani Test', 2], ['Baraka Sample', 1], ['Chiku Example', 0]])
  expect(rows.find(r => r.id === b.id)!.birthday).toEqual({ year: 1990, month: 3, day: 12 })
  expect(rows.find(r => r.id === c.id)).toMatchObject({ birthday: { month: 12, day: 9 }, isMe: true })
  expect(rows.find(r => r.id === a.id)).toMatchObject({ birthday: null, isMe: false })
})
