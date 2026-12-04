import { eq } from 'drizzle-orm'
import type { Db } from '../../server/db/client'
import { person, personRelation } from '../../server/db/schema'
import { reconcilePeople } from '../../server/people/reconcile'
import { insertPerson, listPeople } from '../../server/people/store'
import { putSnapshot } from '../../server/snapshots/store'
import { storeContacts } from '../../server/sources/google/contactsJob'
import { createTestDb } from '../helpers/db'

type IP = { id: string; name: string; isHidden?: boolean }
async function immich(db: Db, people: IP[], takenOn = '2026-12-04') {
  await putSnapshot(db, { source: 'immich', kind: 'people', takenOn, data: people.map(p => ({ birthDate: null, isHidden: false, ...p })) })
}
const contactOf = (id: string, name: string, over: Record<string, unknown> = {}) =>
  ({ resourceName: `people/${id}`, etag: `e-${id}`, names: [{ displayName: name }], ...over })

const byImmich = async (db: Db) => Object.fromEntries((await db.select().from(person)).map(p => [p.immichPersonId ?? `c:${p.contactResource}`, p]))

test('creates a profile per named, unhidden Immich person and none for unnamed or hidden ones', async () => {
  const db = await createTestDb()
  await immich(db, [{ id: 'i1', name: 'Amani Test' }, { id: 'i2', name: '' }, { id: 'i3', name: 'Hidden One', isHidden: true }])
  expect(await reconcilePeople(db)).toMatchObject({ created: 1 })
  const all = await db.select().from(person)
  expect(all.map(p => [p.immichPersonId, p.name, p.nameEdited, p.contactResource])).toEqual([['i1', 'Amani Test', false, null]])
  expect(await reconcilePeople(db)).toMatchObject({ created: 0 })
})

test('links an Immich profile to the one contact with the same name', async () => {
  const db = await createTestDb()
  await immich(db, [{ id: 'i1', name: 'Amani Test' }])
  await storeContacts(db, [contactOf('c1', 'amani  test'), contactOf('c2', 'Baraka Sample')])
  expect(await reconcilePeople(db)).toMatchObject({ created: 1, linked: 1 })
  expect((await byImmich(db)).i1.contactResource).toBe('people/c1')
})

test('a deleted contact is never linked', async () => {
  const db = await createTestDb()
  await immich(db, [{ id: 'i1', name: 'Amani Test' }])
  await storeContacts(db, [contactOf('c1', 'Amani Test')])
  const { contact } = await import('../../server/db/schema')
  await db.update(contact).set({ deletedAt: new Date() })
  await reconcilePeople(db)
  expect((await byImmich(db)).i1.contactResource).toBeNull()
})

test('two contacts named "John Kamau": no link, no merge', async () => {
  const db = await createTestDb()
  await immich(db, [{ id: 'i1', name: 'John Kamau' }])
  await storeContacts(db, [contactOf('c1', 'John Kamau'), contactOf('c2', 'John Kamau')])
  await insertPerson(db, { name: 'John Kamau', contactResource: 'people/c2' })
  expect(await reconcilePeople(db)).toMatchObject({ linked: 0, merged: 0 })
  const all = await byImmich(db)
  expect(all.i1.contactResource).toBeNull()
  expect(all['c:people/c2']).toBeDefined()
  expect(await db.select().from(person)).toHaveLength(2)
})

test('one contact, two Immich people with that name: no link', async () => {
  const db = await createTestDb()
  await immich(db, [{ id: 'i1', name: 'John Kamau' }, { id: 'i2', name: 'John Kamau' }])
  await storeContacts(db, [contactOf('c1', 'John Kamau')])
  expect(await reconcilePeople(db)).toMatchObject({ created: 2, linked: 0 })
  const all = await byImmich(db)
  expect([all.i1.contactResource, all.i2.contactResource]).toEqual([null, null])
})

test('a contact already linked to an Immich profile is not linked to a second one', async () => {
  const db = await createTestDb()
  await immich(db, [{ id: 'i1', name: 'Amani Test' }])
  await storeContacts(db, [contactOf('c1', 'Amani Test')])
  await reconcilePeople(db)
  await immich(db, [{ id: 'i1', name: 'Amani Test' }, { id: 'i2', name: 'Amani Test' }])
  expect(await reconcilePeople(db)).toMatchObject({ created: 1, linked: 0 })
  const all = await byImmich(db)
  expect([all.i1.contactResource, all.i2.contactResource]).toEqual(['people/c1', null])
})

test('merges a contact-only profile with the Immich profile of the same name, keeping relations', async () => {
  const db = await createTestDb()
  await storeContacts(db, [contactOf('c1', 'Amani Test')])
  const fromContact = await insertPerson(db, { name: 'Amani Test', contactResource: 'people/c1', relationToMe: 'cousin' })
  const other = await insertPerson(db, { name: 'Baraka Sample' })
  await immich(db, [{ id: 'i1', name: 'Amani Test' }])
  // The Immich profile exists first (an earlier run), with a relation of its own.
  await insertPerson(db, { name: 'Amani Test', immichPersonId: 'i1' })
  const immichProfile = (await byImmich(db)).i1
  await db.insert(personRelation).values({ aId: other.id, bId: immichProfile.id, aWord: 'friend', bWord: 'friend' })

  expect(await reconcilePeople(db)).toMatchObject({ merged: 1 })
  const all = await db.select().from(person)
  expect(all).toHaveLength(2)
  const survivor = all.find(p => p.id === fromContact.id)!
  expect(survivor).toMatchObject({ immichPersonId: 'i1', contactResource: 'people/c1', relationToMe: 'cousin' })
  const rels = await db.select().from(personRelation)
  expect(rels.map(r => [r.aId, r.bId])).toEqual([[other.id, fromContact.id]])
})

test('a merge drops a relation that would duplicate one the survivor has, or point at itself', async () => {
  const db = await createTestDb()
  await storeContacts(db, [contactOf('c1', 'Amani Test')])
  const keep = await insertPerson(db, { name: 'Amani Test', contactResource: 'people/c1' })
  const other = await insertPerson(db, { name: 'Baraka Sample' })
  const gone = await insertPerson(db, { name: 'Amani Test', immichPersonId: 'i1' })
  await db.insert(personRelation).values([
    { aId: keep.id, bId: other.id, aWord: 'sister', bWord: 'brother' },
    { aId: other.id, bId: gone.id, aWord: 'friend', bWord: 'friend' },
    { aId: gone.id, bId: keep.id, aWord: 'self', bWord: 'self' },
  ])
  await immich(db, [{ id: 'i1', name: 'Amani Test' }])
  expect(await reconcilePeople(db)).toMatchObject({ merged: 1 })
  const rels = await db.select().from(personRelation)
  expect(rels.map(r => [r.aId, r.bId, r.aWord])).toEqual([[keep.id, other.id, 'sister']])
})

test('a removed (hidden) profile isn\'t recreated at the next run', async () => {
  const db = await createTestDb()
  await immich(db, [{ id: 'i1', name: 'Amani Test' }])
  await reconcilePeople(db)
  await db.update(person).set({ hiddenAt: new Date() }).where(eq(person.immichPersonId, 'i1'))
  expect(await reconcilePeople(db)).toMatchObject({ created: 0 })
  expect(await db.select().from(person)).toHaveLength(1)
  expect(await listPeople(db)).toEqual([])
})

test('names follow the contact until edited; an edited name never changes', async () => {
  const db = await createTestDb()
  await immich(db, [{ id: 'i1', name: 'Amani Test' }, { id: 'i2', name: 'Baraka Sample' }])
  await storeContacts(db, [contactOf('c1', 'Amani Test'), contactOf('c2', 'Baraka Sample')])
  await reconcilePeople(db)
  await storeContacts(db, [contactOf('c1', 'Amani T. Test'), contactOf('c2', 'Baraka B. Sample')])
  await db.update(person).set({ name: 'Bazz', nameEdited: true }).where(eq(person.immichPersonId, 'i2'))
  expect(await reconcilePeople(db)).toMatchObject({ renamed: 1 })
  const all = await byImmich(db)
  expect(all.i1.name).toBe('Amani T. Test')
  expect(all.i2.name).toBe('Bazz')
})

test('a profile with no contact follows its Immich name', async () => {
  const db = await createTestDb()
  await immich(db, [{ id: 'i1', name: 'Chiku Example' }])
  await reconcilePeople(db)
  await immich(db, [{ id: 'i1', name: 'Chiku E. Example' }], '2026-12-05')
  expect(await reconcilePeople(db)).toMatchObject({ renamed: 1 })
  expect((await byImmich(db)).i1.name).toBe('Chiku E. Example')
})

test('a contact-only profile keeps following its contact', async () => {
  const db = await createTestDb()
  await storeContacts(db, [contactOf('c9', 'Dalia Example')])
  await insertPerson(db, { name: 'Dalia Example', contactResource: 'people/c9' })
  await storeContacts(db, [contactOf('c9', 'Dalia M. Example')])
  await reconcilePeople(db)
  expect((await db.select().from(person))[0].name).toBe('Dalia M. Example')
})

test('the immich-people job refreshes the snapshot and makes the profiles', async () => {
  const db = await createTestDb()
  const { setSetting } = await import('../../server/settings/store')
  const { runJob } = await import('../../server/jobs/runner')
  const { immichPeople } = await import('../../server/sources/immich/jobs')
  const { fakeFetch } = await import('../helpers/fetch')
  await setSetting(db, 'source.immich', { baseUrl: 'http://immich.test', apiKey: 'k' })
  const fetch = fakeFetch({ '/api/people': { people: [{ id: 'i1', name: 'Amani Test', birthDate: null, isHidden: false }], hasNextPage: false } })
  const r = await runJob(db, immichPeople, { fetch, now: () => new Date('2026-12-04T09:00:00Z') })
  expect(r.stats).toMatchObject({ people: 1, named: 1, created: 1 })
  expect((await listPeople(db)).map(p => p.name)).toEqual(['Amani Test'])
})

test('(#5) an Immich person gone from Immich (merged there): an untouched profile goes; one with its own data stays without it', async () => {
  const db = await createTestDb()
  await immich(db, [{ id: 'i1', name: 'Amani Test' }, { id: 'i2', name: 'Baraka Sample' }, { id: 'i3', name: 'Chiku Example' }])
  await reconcilePeople(db)
  await db.update(person).set({ relationToMe: 'friend', photo: { kind: 'immich-person', id: 'i3' } }).where(eq(person.immichPersonId, 'i3'))
  await immich(db, [{ id: 'i1', name: 'Amani Test' }], '2026-12-05')
  expect(await reconcilePeople(db)).toMatchObject({ removed: 1, unlinked: 1 })
  const all = await db.select().from(person)
  expect(all.map(p => [p.name, p.immichPersonId, p.photo]).sort()).toEqual([['Amani Test', 'i1', null], ['Chiku Example', null, null]])
})

test('(#5) no Immich snapshot at all: nothing is removed', async () => {
  const db = await createTestDb()
  await insertPerson(db, { name: 'Amani Test', immichPersonId: 'i1' })
  expect(await reconcilePeople(db)).toMatchObject({ removed: 0, unlinked: 0 })
  expect(await db.select().from(person)).toHaveLength(1)
})
