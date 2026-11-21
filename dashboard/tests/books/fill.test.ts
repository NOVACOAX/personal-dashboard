import { createTestDb } from '../helpers/db'
import { fakeFetch } from '../helpers/fetch'
import { bestMatch, fillFromOpenLibrary } from '../../server/books/openLibrary'
import { createPhysicalBook, getBook, upsertKavitaBook } from '../../server/books/store'
import type { OpenLibraryHit } from '../../server/sources/openlibrary/client'

const hit = (o: Partial<OpenLibraryHit>): OpenLibraryHit => ({ key: '/works/OL1W', title: 'x', authors: [], year: null, pages: null, coverId: null, subjects: [], ...o })
const doc = (o: Record<string, unknown>) => ({ key: '/works/OL5W', title: 'x', author_name: [], ...o })

test("rejects a hit whose title or author doesn't match", () => {
  const hits = [
    hit({ title: 'Братья Карамазовы', authors: ['Фёдор Михайлович Достоевский'] }),
    hit({ title: 'Hamlet', authors: ['William Shakespeare'] }),
    hit({ title: 'The Lie', authors: ['Ken Ham'] }),
  ]
  expect(bestMatch({ title: 'A Lie In Church', authors: ['Juliet Ever'] }, hits)).toBeNull()
})

test('matches through a subtitle and a leading article', () => {
  const h = hit({ title: 'The Alchemist: A Fable About Following Your Dream', authors: ['Paulo Coelho'] })
  expect(bestMatch({ title: 'Alchemist', authors: ['Paulo Coelho'] }, [h])).toBe(h)
})

test('prefers a qualifying hit with a cover', () => {
  const a = hit({ key: '/works/OL1W', title: 'Dune', authors: ['Frank Herbert'] })
  const b = hit({ key: '/works/OL2W', title: 'Dune', authors: ['Frank Herbert'], coverId: 7 })
  expect(bestMatch({ title: 'Dune', authors: ['Frank Herbert'] }, [a, b])).toBe(b)
})

test('an author name inside another word is not a match', () => {
  expect(bestMatch({ title: 'Ramona', authors: ['Juliet Ever'] }, [hit({ title: 'Ramona', authors: ['Beverly Cleary'] })])).toBeNull()
})

test('never writes pages on a Kavita book', async () => {
  const db = await createTestDb()
  const id = await upsertKavitaBook(db, { seriesId: 3, libraryId: 1, title: 'Dune', authors: ['Frank Herbert'], year: null, pages: null, genres: ['SF'], description: 'd', pagesRead: 0 })
  const f = fakeFetch({ 'search.json': { docs: [doc({ title: 'Dune', author_name: ['Frank Herbert'], number_of_pages_median: 300, first_publish_year: 2015 })] } })
  const r = (await fillFromOpenLibrary(db, id, f))!
  expect(r.matched).toBe(true)
  expect(r.filled.slice(0, 2)).toEqual(['openLibraryKey', 'year'])
  expect(r.filled).not.toContain('pages')
  expect((await getBook(db, id))!.pages).toBeNull()
})

test("fills only empty fields and doesn't mark them edited", async () => {
  const db = await createTestDb()
  const b = await createPhysicalBook(db, { title: 'Dune', authors: ['Frank Herbert'], year: 1988, description: 'mine' })
  const f = fakeFetch({ 'search.json': { docs: [doc({ title: 'Dune', author_name: ['Frank Herbert'], first_publish_year: 1965, cover_i: 99 })] } })
  const r = (await fillFromOpenLibrary(db, b.id, f))!
  expect(r.book.year).toBe(1988)
  expect(r.filled).toContain('cover')
  expect(r.book.coverRef).toBe('openlibrary:99')
  expect(r.book.edited.coverRef).toBeUndefined()
  expect(r.book.edited).toEqual({})
})

test('no match: matched false, nothing written', async () => {
  const db = await createTestDb()
  const b = await createPhysicalBook(db, { title: 'A Lie In Church', authors: ['Juliet Ever'] })
  const f = fakeFetch({ 'search.json': { docs: [doc({ title: 'Братья Карамазовы', author_name: ['Фёдор Достоевский'], cover_i: 5 })] } })
  const r = (await fillFromOpenLibrary(db, b.id, f))!
  expect(r).toMatchObject({ matched: false, filled: [] })
  const after = (await getBook(db, b.id))!
  expect(after.updatedAt).toBe(b.updatedAt)
  expect(after.coverRef).toBeNull()
})
