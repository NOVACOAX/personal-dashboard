import { eq } from 'drizzle-orm'
import type { Db } from '../../server/db/client'
import { person, personRelation } from '../../server/db/schema'
import { buildProfile } from '../../server/people/profile'
import { getPerson, insertPerson, personByImmich } from '../../server/people/store'
import { getSetting, setSetting } from '../../server/settings/store'
import { createTestDb } from '../helpers/db'
import { fakeFetch } from '../helpers/fetch'
import { contacts, gcontact, immichSnap } from '../helpers/people'
import { callRoute, statusOf } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))
beforeEach(async () => {
  db = await createTestDb()
  await setSetting(db, 'source.immich', { baseUrl: 'http://immich.test', apiKey: 'k' })
})
afterEach(() => { vi.unstubAllGlobals() })

const now = new Date('2026-12-04T09:00:00Z')
const addRelation = (id: number, body: unknown) => callRoute<{ id: number }>('../../server/api/persons/[id]/relations.post.ts', { params: { id: String(id) }, body })
const accept = (body: unknown) => callRoute<{ ok: true; personId?: number; immich?: string }>('../../server/api/persons/suggestions/accept.post.ts', { params: {}, body })
const dismiss = (key: string) => callRoute('../../server/api/persons/suggestions/dismiss.post.ts', { params: {}, body: { key } })
const inbox = () => callRoute<{ suggestions: { key: string; names?: unknown }[] }>('../../server/api/persons/inbox.get.ts', { params: {} }).then(r => r.suggestions)

test('adding Mary as Jane\'s mother shows "Mary: mother" on Jane and "Jane: daughter" on Mary', async () => {
  const jane = await insertPerson(db, { name: 'Jane Example' })
  const mary = await insertPerson(db, { name: 'Mary Example' })
  // On Mary's profile: Mary is Jane's mother.
  await addRelation(mary.id, { otherId: jane.id, myWord: 'mother', theirWord: 'daughter' })
  expect((await buildProfile(db, jane.id, now))!.relations).toMatchObject([{ otherId: mary.id, otherName: 'Mary Example', word: 'mother' }])
  expect((await buildProfile(db, mary.id, now))!.relations).toMatchObject([{ otherId: jane.id, otherName: 'Jane Example', word: 'daughter' }])
})

test('a second relation for the same pair is 409, either order; self is 400; deleting works from either side', async () => {
  const a = await insertPerson(db, { name: 'Amani Test' })
  const b = await insertPerson(db, { name: 'Baraka Sample' })
  const { id } = await addRelation(a.id, { otherId: b.id, myWord: 'friend', theirWord: 'friend' })
  expect(await statusOf(addRelation(a.id, { otherId: b.id, myWord: 'sister', theirWord: 'brother' }))).toBe(409)
  expect(await statusOf(addRelation(b.id, { otherId: a.id, myWord: 'brother', theirWord: 'sister' }))).toBe(409)
  expect(await statusOf(addRelation(a.id, { otherId: a.id, myWord: 'x', theirWord: 'y' }))).toBe(400)
  expect(await statusOf(addRelation(a.id, { otherId: 999, myWord: 'x', theirWord: 'y' }))).toBe(404)
  expect(await statusOf(addRelation(a.id, { otherId: b.id, myWord: '', theirWord: 'y' }))).toBe(400)
  const c = await insertPerson(db, { name: 'Chiku Example' })
  expect(await statusOf(callRoute('../../server/api/persons/[id]/relations/[rid].delete.ts', { params: { id: String(c.id), rid: String(id) } }))).toBe(404)
  await callRoute('../../server/api/persons/[id]/relations/[rid].delete.ts', { params: { id: String(b.id), rid: String(id) } })
  expect(await db.select().from(personRelation)).toEqual([])
})

test('deleting a person removes its relations', async () => {
  const a = await insertPerson(db, { name: 'Amani Test' })
  const b = await insertPerson(db, { name: 'Baraka Sample' })
  await addRelation(a.id, { otherId: b.id, myWord: 'friend', theirWord: 'friend' })
  await db.delete(person).where(eq(person.id, b.id))
  expect(await db.select().from(personRelation)).toEqual([])
})

test('accepting a link suggestion links and the suggestion is gone', async () => {
  await immichSnap(db, [{ id: 'i1', name: 'John Kamau' }])
  await contacts(db, gcontact('c1', 'John Kamau'), gcontact('c2', 'John Kamau'))
  const john = await insertPerson(db, { name: 'John Kamau', immichPersonId: 'i1' })
  vi.stubGlobal('fetch', fakeFetch({}))
  await accept({ key: `link:${john.id}:people/c2` })
  expect((await getPerson(db, john.id))!.contactResource).toBe('people/c2')
  expect(await inbox()).toEqual([])
  expect(await statusOf(accept({ key: `link:${john.id}:people/c1` }))).toBe(404)
})

test('accepting a link to a contact with its own profile merges them', async () => {
  await immichSnap(db, [{ id: 'i1', name: 'Amani' }])
  await contacts(db, gcontact('c1', 'Amani Test'), gcontact('c9', 'Amani Other'))
  const face = await insertPerson(db, { name: 'Amani', immichPersonId: 'i1' })
  const fromContact = await insertPerson(db, { name: 'Amani Test', contactResource: 'people/c1', relationToMe: 'cousin' })
  const fetch = fakeFetch({ 'immich.test/api/people/i1': { id: 'i1' }, 'immich.test/api/people?': { people: [], hasNextPage: false } })
  vi.stubGlobal('fetch', fetch)
  const r = await accept({ key: `link:${face.id}:people/c1`, keep: 'contact' })
  expect(r.personId).toBe(fromContact.id)
  expect(await getPerson(db, face.id)).toBeNull()
  expect(await getPerson(db, fromContact.id)).toMatchObject({ immichPersonId: 'i1', contactResource: 'people/c1', relationToMe: 'cousin', name: 'Amani Test' })
})

test('accepting a link with different names needs keep; keep contact renames in Immich, keep immich leaves the contact alone and marks the name edited', async () => {
  await immichSnap(db, [{ id: 'i1', name: 'Amani' }, { id: 'i2', name: 'Bazz' }])
  await contacts(db, gcontact('c1', 'Amani Test'), gcontact('c2', 'Baraka Sample', { nicknames: [{ value: 'Bazz' }] }))
  const amani = await insertPerson(db, { name: 'Amani', immichPersonId: 'i1' })
  const bazz = await insertPerson(db, { name: 'Bazz', immichPersonId: 'i2' })
  const s = (await inbox()).find(x => x.key === `link:${amani.id}:people/c1`)!
  expect(s.names).toEqual({ immich: 'Amani', contact: 'Amani Test' })

  const fetch = fakeFetch({
    'immich.test/api/people/i1': { id: 'i1', name: 'Amani Test' },
    'immich.test/api/people?': { people: [{ id: 'i1', name: 'Amani Test', birthDate: null, isHidden: false }, { id: 'i2', name: 'Bazz', birthDate: null, isHidden: false }], hasNextPage: false },
  })
  vi.stubGlobal('fetch', fetch)
  const missing = await accept({ key: `link:${amani.id}:people/c1` }).catch(e => e as { statusCode: number; message: string })
  expect(missing).toMatchObject({ statusCode: 400 })
  expect((missing as { message: string }).message).toContain('Amani Test')
  expect(fetch.calls).toHaveLength(0)

  expect(await accept({ key: `link:${amani.id}:people/c1`, keep: 'contact' })).toMatchObject({ immich: 'renamed' })
  expect(fetch.calls[0]).toMatchObject({ url: 'http://immich.test/api/people/i1', init: { method: 'PUT', body: JSON.stringify({ name: 'Amani Test' }) } })
  expect(await getPerson(db, amani.id)).toMatchObject({ name: 'Amani Test', nameEdited: false, contactResource: 'people/c1' })

  const before = fetch.calls.length
  await accept({ key: `link:${bazz.id}:people/c2`, keep: 'immich' })
  expect(fetch.calls).toHaveLength(before)
  expect(await getPerson(db, bazz.id)).toMatchObject({ name: 'Bazz', nameEdited: true, contactResource: 'people/c2' })
})

test('accepting a relation suggestion creates it with the suggested words', async () => {
  await contacts(db,
    gcontact('c4', 'Jane Example', { genders: [{ value: 'female' }], relations: [{ person: 'Mary Example', type: 'mother' }] }),
    gcontact('c5', 'Mary Example'))
  const jane = await insertPerson(db, { name: 'Jane Example', contactResource: 'people/c4' })
  const mary = await insertPerson(db, { name: 'Mary Example', contactResource: 'people/c5' })
  await accept({ key: `rel:${mary.id}:${jane.id}:parent` })
  expect((await buildProfile(db, jane.id, now))!.relations).toMatchObject([{ otherName: 'Mary Example', word: 'mother' }])
  expect((await buildProfile(db, mary.id, now))!.relations).toMatchObject([{ otherName: 'Jane Example', word: 'daughter' }])
  expect(await inbox()).toEqual([])
})

test('dismissing hides it for good', async () => {
  await immichSnap(db, [{ id: 'i1', name: 'John Kamau' }])
  await contacts(db, gcontact('c1', 'John Kamau'), gcontact('c2', 'John Kamau'))
  const john = await insertPerson(db, { name: 'John Kamau', immichPersonId: 'i1' })
  await dismiss(`link:${john.id}:people/c1`)
  await dismiss(`link:${john.id}:people/c1`)
  expect((await inbox()).map(s => s.key)).toEqual([`link:${john.id}:people/c2`])
  expect(await getSetting(db, 'people.dismissed')).toEqual([`link:${john.id}:people/c1`])
  expect(await statusOf(dismiss('nonsense'))).toBe(400)
  expect(await personByImmich(db, 'i1')).toMatchObject({ contactResource: null })
})

test('(#2) accepting a link keeps a name edited on the dashboard: no name choice, nothing renamed', async () => {
  await immichSnap(db, [{ id: 'i1', name: 'Amani' }])
  await contacts(db, gcontact('c1', 'Amani Test'))
  const mum = await insertPerson(db, { name: 'Mum', nameEdited: true, immichPersonId: 'i1' })
  const s = (await inbox()).find(x => x.key === `link:${mum.id}:people/c1`)!
  expect(s.names).toBeNull()
  const fetch = fakeFetch({ 'immich.test/api/people?': { people: [], hasNextPage: false } })
  vi.stubGlobal('fetch', fetch)
  await accept({ key: s.key })
  expect(fetch.calls.filter(c => c.init?.method === 'PUT')).toHaveLength(0)
  expect(await getPerson(db, mum.id)).toMatchObject({ name: 'Mum', nameEdited: true, contactResource: 'people/c1' })
})
