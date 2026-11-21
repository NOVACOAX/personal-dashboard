import type { Db } from '../../server/db/client'
import { addNote, upsertKavitaBook } from '../../server/books/store'
import { createTestDb } from '../helpers/db'
import { callRoute, statusOf } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))

const R = '../../server/api/books/[id]'
const list = (id: number) => callRoute<{ id: number }[]>(`${R}/notes.get.ts`, { params: { id: String(id) } })

test('a note is deleted, restored, and an unknown id is a 404', async () => {
  db = await createTestDb()
  const id = await upsertKavitaBook(db, { seriesId: 1, libraryId: 1, title: 'T', authors: [], year: null, pages: null, genres: [], description: null, pagesRead: 0 })
  const n = await addNote(db, id, 'hello')
  const params = { id: String(id), nid: String(n.id) }

  expect(await callRoute(`${R}/notes/[nid].delete.ts`, { params })).toEqual({ ok: true })
  expect((await list(id)).map(x => x.id)).toEqual([])

  expect(await callRoute(`${R}/notes/[nid]/restore.post.ts`, { params })).toMatchObject({ id: n.id, text: 'hello' })
  expect((await list(id)).map(x => x.id)).toEqual([n.id])

  expect(await statusOf(callRoute(`${R}/notes/[nid].delete.ts`, { params: { id: String(id), nid: '999' } }))).toBe(404)
})

test('a highlight is restored through its route', async () => {
  db = await createTestDb()
  const id = await upsertKavitaBook(db, { seriesId: 1, libraryId: 1, title: 'T', authors: [], year: null, pages: null, genres: [], description: null, pagesRead: 0 })
  const { addHighlight } = await import('../../server/books/store')
  const h = await addHighlight(db, id, { quote: 'q', page: 3 })
  const params = { id: String(id), hid: String(h.id) }
  expect(await callRoute(`${R}/highlights/[hid].delete.ts`, { params })).toEqual({ ok: true })
  expect(await statusOf(callRoute(`${R}/highlights/[hid].delete.ts`, { params }))).toBe(404)
  expect(await callRoute(`${R}/highlights/[hid]/restore.post.ts`, { params })).toMatchObject({ id: h.id })
})
