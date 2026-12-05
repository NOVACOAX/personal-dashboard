import type { Db } from '../../server/db/client'
import { insertPerson } from '../../server/people/store'
import { createTestDb } from '../helpers/db'
import { contacts, gcontact } from '../helpers/people'
import { callRoute, statusOf } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))
beforeEach(async () => { db = await createTestDb() })

const route = (name: string, id: number, e: { query?: Record<string, string>; body?: unknown } = {}) =>
  callRoute<Record<string, unknown>>(`../../server/api/persons/[id]/${name}`, { params: { id: String(id) }, ...e })

test('preview, link and unlink answer, and refuse what they should', async () => {
  await contacts(db, gcontact('c1', 'Amani Test'), gcontact('c2', 'Baraka Sample'))
  const p = await insertPerson(db, { name: 'Amani Test', immichPersonId: 'i1' })
  const gone = await insertPerson(db, { name: 'Gone', immichPersonId: 'i2', hiddenAt: new Date() })
  expect(await route('link-preview.get.ts', p.id, { query: { contact: 'people/c1' } })).toMatchObject({ rows: [], comes: [], stays: [] })
  expect(await statusOf(route('link-preview.get.ts', p.id, { query: { contact: 'nope' } }))).toBe(400)
  expect(await statusOf(route('link-preview.get.ts', p.id, { query: { contact: 'people/c9' } }))).toBe(404)
  expect(await statusOf(route('link-preview.get.ts', gone.id, { query: { contact: 'people/c1' } }))).toBe(404)
  expect(await statusOf(route('link.post.ts', p.id, { body: { contact: 'people/c1', keep: { phone: 'mine' } } }))).toBe(400)
  expect(await route('link.post.ts', p.id, { body: { contact: 'people/c1', keep: {} } })).toMatchObject({ ok: true })
  expect(await statusOf(route('link.post.ts', p.id, { body: { contact: 'people/c2', keep: {} } }))).toBe(409)
  expect(await route('unlink.post.ts', p.id)).toEqual({ ok: true })
  expect(await statusOf(route('unlink.post.ts', p.id))).toBe(400)
})

test('the contact search for linking says who holds each contact', async () => {
  await contacts(db, gcontact('c1', 'Amani Test'), gcontact('c2', 'Amani Other'), gcontact('c3', 'Amani Third'))
  const face = await insertPerson(db, { name: 'Amani Face', immichPersonId: 'i1', contactResource: 'people/c1' })
  const only = await insertPerson(db, { name: 'Amani Other', contactResource: 'people/c2' })
  const r = await callRoute<{ contacts: { resourceName: string; heldBy: unknown }[] }>('../../server/api/persons/contacts.get.ts', { params: {}, query: { q: 'amani', for: 'link' } })
  expect(Object.fromEntries(r.contacts.map(c => [c.resourceName, c.heldBy]))).toEqual({
    'people/c1': { id: face.id, name: 'Amani Face', blocking: true },
    'people/c2': { id: only.id, name: 'Amani Other', blocking: false },
    'people/c3': null,
  })
  const add = await callRoute<{ contacts: { resourceName: string }[] }>('../../server/api/persons/contacts.get.ts', { params: {}, query: { q: 'amani' } })
  expect(add.contacts.map(c => c.resourceName)).toEqual(['people/c3'])
})
