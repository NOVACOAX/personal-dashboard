import { createTestDb } from '../helpers/db'
import { addHighlight, addNote, deleteHighlight, getBook, listBooks, updateBook, updateHighlight, upsertKavitaBook } from '../../server/books/store'

const series = (o: Partial<Parameters<typeof upsertKavitaBook>[1]> = {}) => ({
  seriesId: 7, libraryId: 1, title: 'Atomic Habits', authors: ['James Clear'], year: 2018, pages: 320,
  genres: ['Self-help'], description: 'From Kavita', pagesRead: 0, ...o,
})

test("library sync never overwrites the user's edits", async () => {
  const db = await createTestDb()
  const id = await upsertKavitaBook(db, series())
  await updateBook(db, id, { rating: 5, description: 'mine' })
  await upsertKavitaBook(db, series({ description: 'New text from Kavita', title: 'Atomic Habits (2nd)' }))
  const b = (await getBook(db, id))!
  expect(b).toMatchObject({ description: 'mine', rating: 5, title: 'Atomic Habits (2nd)', source: 'kavita', kavitaSeriesId: 7, kavitaLibraryId: 1 })
  expect(b.edited).toEqual({ rating: true, description: true })
  expect(await listBooks(db, {})).toHaveLength(1)
})

test('status follows Kavita progress unless set by hand', async () => {
  const db = await createTestDb()
  const id = await upsertKavitaBook(db, series())
  expect((await getBook(db, id))!.status).toBe('not-started')
  await upsertKavitaBook(db, series({ pagesRead: 40 }))
  expect((await getBook(db, id))!).toMatchObject({ status: 'reading', progressPage: 40 })
  await upsertKavitaBook(db, series({ pagesRead: 320 }))
  expect((await getBook(db, id))!.status).toBe('finished')
  await updateBook(db, id, { status: 'stopped' })
  await upsertKavitaBook(db, series({ pagesRead: 100 }))
  expect((await getBook(db, id))!).toMatchObject({ status: 'stopped', progressPage: 100 })
})

test('highlights keep page, chapter, colour and note', async () => {
  const db = await createTestDb()
  const id = await upsertKavitaBook(db, series())
  const h = await addHighlight(db, id, { quote: 'You do not rise to the level of your goals.', page: 27, chapter: '1', color: 'amber', note: 'systems' })
  expect(h).toMatchObject({ bookId: id, quote: 'You do not rise to the level of your goals.', page: 27, chapter: '1', color: 'amber', note: 'systems' })
  const changed = await updateHighlight(db, id, h.id, { color: 'green', note: null })
  expect(changed).toMatchObject({ color: 'green', note: null, page: 27 })
  await addNote(db, id, 'Re-read chapter 3')
  expect(await deleteHighlight(db, id, h.id)).toBe(true)
  expect(await deleteHighlight(db, id, h.id)).toBe(false)
})

test('books list filters by status and source and sorts by title or rating', async () => {
  const db = await createTestDb()
  const a = await upsertKavitaBook(db, series({ seriesId: 1, title: 'Zebra' }))
  await upsertKavitaBook(db, series({ seriesId: 2, title: 'Apple', pagesRead: 10 }))
  await updateBook(db, a, { rating: 4 })
  expect((await listBooks(db, { sort: 'title' })).map(b => b.title)).toEqual(['Apple', 'Zebra'])
  expect((await listBooks(db, { sort: 'rating' })).map(b => b.title)).toEqual(['Zebra', 'Apple'])
  expect((await listBooks(db, { status: 'reading' })).map(b => b.title)).toEqual(['Apple'])
  expect(await listBooks(db, { source: 'physical' })).toEqual([])
})
