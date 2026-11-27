import { and, eq } from 'drizzle-orm'
import { createTestDb } from '../../helpers/db'
import { fakeFetch } from '../../helpers/fetch'
import fixture from '../../fixtures/kavita/annotation.json'
import { bookHighlight } from '../../../server/db/schema'
import { addHighlight, listHighlights, upsertKavitaVolumes } from '../../../server/books/store'
import { runJob } from '../../../server/jobs/runner'
import { setSourceConfig } from '../../../server/lib/sourceConfig'
import { type AnnotationDto, annotationsToHighlights, kavitaAnnotations, slotColor } from '../../../server/sources/kavita/annotations'

// The user's highlight made in Kavita's web reader on 2026-11-26 (eight paragraphs of Goosebumps 1, slot 0, a note),
// with the book's words replaced.
const mine = fixture as unknown as AnnotationDto
const goose = { seriesId: 1, libraryId: 1, title: 'Goosebumps', authors: [], year: null, pages: 43, genres: [], description: null, pagesRead: 0 }
const now = () => new Date('2026-11-26T12:00:00Z')

async function setUp() {
  const db = await createTestDb()
  await setSourceConfig(db, 'kavita', { baseUrl: 'http://kv-ann', apiKey: 'k' })
  const { bookIds } = await upsertKavitaVolumes(db, goose, [
    { volumeId: 20, number: 1, title: 'Welcome to Dead House', pages: 20, pagesRead: 0, chapterIds: [20] },
    { volumeId: 21, number: 2, title: 'Stay Out of the Basement', pages: 23, pagesRead: 0, chapterIds: [21] },
  ])
  return { db, bookIds }
}
const kavita = (list: AnnotationDto[]) => fakeFetch({ '/api/Plugin/authenticate': { token: 't' }, '/api/Annotation/all-filtered': list })
const rows = (db: Awaited<ReturnType<typeof createTestDb>>, bookId: number) =>
  db.select().from(bookHighlight).where(eq(bookHighlight.bookId, bookId)).orderBy(bookHighlight.id)

test('slots map to the nearest of the dashboard colours', () => {
  expect([0, 1, 2, 3, 4, 7].map(slotColor)).toEqual(['blue', 'green', 'amber', 'amber', 'pink', 'amber'])
})

test('the fixture maps to one highlight on its volume with colour, page and note', () => {
  const [h] = annotationsToHighlights([mine], (series, chapter) => (series === 1 && chapter === 20 ? 77 : null))
  expect(h).toEqual({
    bookId: 77, quote: mine.selectedText, page: 3, chapter: null, color: 'blue', note: 'A test here',
    sourceId: 'kavita:3', createdAt: new Date('2026-11-26T11:10:46.374Z'),
  })
})

test('the job imports it; a second run changes nothing', async () => {
  const { db, bookIds } = await setUp()
  expect((await runJob(db, kavitaAnnotations, { fetch: kavita([mine]), now })).stats).toEqual({ added: 1, updated: 0, deleted: 0, skipped: 0 })
  expect((await runJob(db, kavitaAnnotations, { fetch: kavita([mine]), now })).stats).toEqual({ added: 0, updated: 0, deleted: 0, skipped: 0 })
  const list = await listHighlights(db, bookIds[0]!)
  expect(list).toHaveLength(1)
  expect(list[0]).toMatchObject({ quote: mine.selectedText, color: 'blue', note: 'A test here', page: 3 })
})

test('an edited note or colour updates the row', async () => {
  const { db, bookIds } = await setUp()
  await runJob(db, kavitaAnnotations, { fetch: kavita([mine]), now })
  const edited = { ...mine, selectedSlotIndex: 1, comment: 'x', commentHtml: '<p>Changed</p>', commentPlainText: 'Changed', lastModifiedUtc: '2026-11-26T11:30:00' }
  expect((await runJob(db, kavitaAnnotations, { fetch: kavita([edited]), now })).stats).toMatchObject({ updated: 1 })
  expect((await listHighlights(db, bookIds[0]!))[0]).toMatchObject({ color: 'green', note: 'Changed' })
})

test('a highlight removed in Kavita is soft-deleted; Notion and hand-made ones are untouched', async () => {
  const { db, bookIds } = await setUp()
  await addHighlight(db, bookIds[0]!, { quote: 'From Notion', color: 'amber' }, { sourceId: 'notion:abc' })
  await addHighlight(db, bookIds[0]!, { quote: 'Typed on the web' })
  const other = { ...mine, id: 4, selectedText: 'Another one' }
  await runJob(db, kavitaAnnotations, { fetch: kavita([mine, other]), now })
  expect((await runJob(db, kavitaAnnotations, { fetch: kavita([other]), now })).stats).toMatchObject({ deleted: 1 })
  const all = await rows(db, bookIds[0]!)
  expect(all.map(r => [r.quote === mine.selectedText ? 'kavita' : r.quote, r.deletedAt !== null])).toEqual([['From Notion', false], ['Typed on the web', false], ['kavita', true], ['Another one', false]])
})

test('a Kavita highlight deleted on the dashboard stays deleted (no copy comes back)', async () => {
  const { db } = await setUp()
  await runJob(db, kavitaAnnotations, { fetch: kavita([mine]), now })
  await db.update(bookHighlight).set({ deletedAt: new Date() }).where(eq(bookHighlight.sourceId, 'kavita:3'))
  expect((await runJob(db, kavitaAnnotations, { fetch: kavita([mine]), now })).stats).toEqual({ added: 0, updated: 0, deleted: 0, skipped: 0 })
  const all = await db.select().from(bookHighlight).where(and(eq(bookHighlight.sourceId, 'kavita:3')))
  expect(all).toHaveLength(1)
  expect(all[0]!.deletedAt).not.toBeNull()
})

test('an annotation on a series the dashboard does not know is skipped; on a chapter of no volume it goes to the series', async () => {
  const { db, bookIds } = await setUp()
  const stats = (await runJob(db, kavitaAnnotations, { fetch: kavita([{ ...mine, id: 8, seriesId: 99 }, { ...mine, id: 9, chapterId: 555 }]), now })).stats
  expect(stats).toEqual({ added: 1, updated: 0, deleted: 0, skipped: 1 })
  expect((await listHighlights(db, bookIds[0]!)).map(h => h.quote)).toEqual([mine.selectedText])
})

test('every page of annotations is read', async () => {
  const { db } = await setUp()
  const many = Array.from({ length: 130 }, (_, i) => ({ ...mine, id: 100 + i }))
  const fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/authenticate')) return Response.json({ token: 't' })
    const page = Number(url.searchParams.get('PageNumber'))
    const size = Number(url.searchParams.get('PageSize'))
    return Response.json(many.slice((page - 1) * size, page * size))
  }) as typeof globalThis.fetch
  expect((await runJob(db, kavitaAnnotations, { fetch, now })).stats).toMatchObject({ added: 130 })
})

test('an empty answer from Kavita (a hiccup) deletes nothing', async () => {
  const { db, bookIds } = await setUp()
  await runJob(db, kavitaAnnotations, { fetch: kavita([mine]), now })
  expect((await runJob(db, kavitaAnnotations, { fetch: kavita([]), now })).stats).toMatchObject({ deleted: 0 })
  expect(await listHighlights(db, bookIds[0]!)).toHaveLength(1)
})
