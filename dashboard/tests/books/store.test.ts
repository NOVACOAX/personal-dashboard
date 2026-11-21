import { createTestDb } from '../helpers/db'
import { addHighlight, addNote, deleteHighlight, deleteNote, getBook, listBooks, listHighlights, listNotes, restoreHighlight, restoreNote, updateBook, updateHighlight, upsertKavitaBook, upsertKavitaVolumes } from '../../server/books/store'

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

describe('deleting notes and highlights', () => {
  test('deleted notes and highlights leave the lists', async () => {
    const db = await createTestDb()
    const id = await upsertKavitaBook(db, series())
    const n1 = await addNote(db, id, 'one')
    await addNote(db, id, 'two')
    expect(await deleteNote(db, id, n1.id)).toBe(true)
    expect(await listNotes(db, id)).toHaveLength(1)
    const h1 = await addHighlight(db, id, { quote: 'a', page: 1 })
    await addHighlight(db, id, { quote: 'b', page: 2 })
    expect(await deleteHighlight(db, id, h1.id)).toBe(true)
    expect((await listHighlights(db, id)).map(h => h.quote)).toEqual(['b'])
  })

  test('restore brings back the same row', async () => {
    const db = await createTestDb()
    const id = await upsertKavitaBook(db, series())
    await addHighlight(db, id, { quote: 'first', page: 1 })
    const h = await addHighlight(db, id, { quote: 'middle', page: 5 })
    await addHighlight(db, id, { quote: 'last', page: 9 })
    await deleteHighlight(db, id, h.id)
    const back = await restoreHighlight(db, id, h.id)
    expect(back).toMatchObject({ id: h.id, createdAt: h.createdAt, quote: 'middle' })
    expect((await listHighlights(db, id)).map(x => x.quote)).toEqual(['first', 'middle', 'last'])
  })

  test('restore twice is fine', async () => {
    const db = await createTestDb()
    const id = await upsertKavitaBook(db, series())
    const n = await addNote(db, id, 'keep me')
    await deleteNote(db, id, n.id)
    expect(await restoreNote(db, id, n.id)).toMatchObject({ id: n.id, text: 'keep me' })
    expect(await restoreNote(db, id, n.id)).toMatchObject({ id: n.id, text: 'keep me', createdAt: n.createdAt })
    expect(await listNotes(db, id)).toHaveLength(1)
  })

  test('delete twice is false', async () => {
    const db = await createTestDb()
    const id = await upsertKavitaBook(db, series())
    const n = await addNote(db, id, 'x')
    expect(await deleteNote(db, id, n.id)).toBe(true)
    expect(await deleteNote(db, id, n.id)).toBe(false)
  })

  test("a note of another book can't be deleted", async () => {
    const db = await createTestDb()
    const id = await upsertKavitaBook(db, series())
    const other = await upsertKavitaBook(db, series({ seriesId: 8, title: 'Other' }))
    const n = await addNote(db, id, 'x')
    expect(await deleteNote(db, other, n.id)).toBe(false)
    expect(await listNotes(db, id)).toHaveLength(1)
  })
})

test('kavita sync keeps a filled value when Kavita sends none', async () => {
  const db = await createTestDb()
  const id = await upsertKavitaBook(db, series({ description: null, genres: [] }))
  await updateBook(db, id, { description: 'From Open Library', genres: ['Habit'] }, { markEdited: false })
  await upsertKavitaBook(db, series({ description: null, genres: [], title: 'Atomic Habits' }))
  expect((await getBook(db, id))!).toMatchObject({ description: 'From Open Library', genres: ['Habit'] })
})

describe('a Kavita series split into volumes', () => {
  const goose = () => series({ seriesId: 1, title: 'Goosebumps', authors: ['R. L. Stine'], pages: 74, pagesRead: 0, description: 'Scary' })
  const vols = [
    { volumeId: 20, number: 1, title: 'Welcome to Dead House', pages: 20, pagesRead: 20, chapterIds: [20] },
    { volumeId: 18, number: 2, title: 'Stay Out of the Basement', pages: 23, pagesRead: 6, chapterIds: [18] },
    { volumeId: 43, number: 3, title: 'Monster Blood', pages: 31, pagesRead: 0, chapterIds: [43] },
  ]

  test('splitting keeps the old book as volume 1', async () => {
    const db = await createTestDb()
    const old = await upsertKavitaBook(db, goose())
    await updateBook(db, old, { rating: 4 })
    await addNote(db, old, 'loved it')
    const r = await upsertKavitaVolumes(db, goose(), vols)
    const books = await listBooks(db, { sort: 'title' })
    expect(books).toHaveLength(3)
    const first = books.find(b => b.id === old)!
    expect(first).toMatchObject({ seriesIndex: 1, rating: 4, title: 'Welcome to Dead House', kavitaVolumeId: 20, pages: 20, status: 'finished' })
    expect((await listNotes(db, old)).map(n => n.text)).toEqual(['loved it'])
    expect(new Set(books.map(b => b.seriesId))).toEqual(new Set([r.seriesId]))
    expect(books.map(b => b.coverRef).sort()).toEqual(['kavita-volume:18', 'kavita-volume:20', 'kavita-volume:43'])
    expect(books.find(b => b.kavitaVolumeId === 18)).toMatchObject({ seriesIndex: 2, status: 'reading', progressPage: 6, authors: ['R. L. Stine'], source: 'kavita', kavitaSeriesId: 1 })
    expect(r.bookIds[0]).toBe(old)
  })

  test('re-running the split adds nothing', async () => {
    const db = await createTestDb()
    await upsertKavitaBook(db, goose())
    const a = await upsertKavitaVolumes(db, goose(), vols)
    const b = await upsertKavitaVolumes(db, goose(), vols)
    expect(b).toEqual(a)
    expect(await listBooks(db, {})).toHaveLength(3)
  })

  test("an edited title stays through the split", async () => {
    const db = await createTestDb()
    const old = await upsertKavitaBook(db, goose())
    await updateBook(db, old, { title: 'My Goosebumps' })
    await upsertKavitaVolumes(db, goose(), vols)
    expect((await getBook(db, old))!.title).toBe('My Goosebumps')
  })
})

test('review: a split series that Kavita later sends as one book keeps its volume books, no new combined book', async () => {
  const db = await createTestDb()
  const goose = series({ seriesId: 1, title: 'Goosebumps', authors: ['R. L. Stine'], pages: 74 })
  const { bookIds } = await upsertKavitaVolumes(db, goose, [
    { volumeId: 20, number: 1, title: 'Welcome to Dead House', pages: 20, pagesRead: 0, chapterIds: [20] },
    { volumeId: 18, number: 2, title: 'Stay Out of the Basement', pages: 23, pagesRead: 0, chapterIds: [18] },
  ])
  expect(await upsertKavitaBook(db, goose)).toBe(bookIds[0])
  expect(await listBooks(db, {})).toHaveLength(2)
})
