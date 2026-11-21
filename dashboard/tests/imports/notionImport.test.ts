import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import snapshot from '../fixtures/notion/book-tracker.json'
import { createTestDb } from '../helpers/db'
import { fakeFetch } from '../helpers/fetch'
import type { Db } from '../../server/db/client'
import { addNote, createPhysicalBook, deleteHighlight, deleteNote, getBook, listBooks, listHighlights, listNotes, updateBook } from '../../server/books/store'
import { importNotionBooks } from '../../server/imports/notion/importer'
import { type NotionSnapshot, NotionSnapshotSchema } from '../../server/imports/notion/snapshot'
import { notionBooks } from '../../server/imports/notion/jobs'
import { buildReadingSummary } from '../../server/insights/reading'
import { runJob } from '../../server/jobs/runner'

const snap = NotionSnapshotSchema.parse(snapshot) as NotionSnapshot
// Open Library: Death of a Dreamer has no cover there, Traction City has one, Confessions is unknown.
const ol = () => fakeFetch({
  'title=Death+of+a+Dreamer': { docs: [{ key: '/works/OL11W', title: 'Death of a Dreamer', author_name: ['M. C. Beaton'], first_publish_year: 2006 }] },
  'title=Traction+City': { docs: [{ key: '/works/OL12W', title: 'Traction City', author_name: ['Philip Reeve'], cover_i: 555 }] },
  'title=Confessions': { docs: [] },
  '/works/': { description: 'From Open Library' },
})

/** Book #4 as on the server on 2026-11-21. */
async function seedAlchemist(db: Db) {
  const b = await createPhysicalBook(db, { title: 'The Alchemist', authors: ['Paulo Coelho'], pages: 197, openLibraryKey: '/works/OL796465W', coverRef: 'openlibrary:1' })
  await updateBook(db, b.id, { title: 'The Alchemist', rating: 5, status: 'finished' })
  await addNote(db, b.id, 'test note')
  return b.id
}
const byTitle = async (db: Db, t: string) => (await listBooks(db, {})).find(b => b.title === t)!

test('merges The Alchemist into the existing book', async () => {
  const db = await createTestDb()
  const id = await seedAlchemist(db)
  const r = await importNotionBooks(db, snap, ol())
  expect(r.merged).toEqual(['The Alchemist'])
  const b = (await getBook(db, id))!
  expect(b).toMatchObject({ pages: 211, rating: 5, title: 'The Alchemist', status: 'finished', finishedOn: '2024-01-14', startedOn: '2024-01-03', genres: ['Fiction', 'Philosophy'] })
  expect(b.notionPageId).toBe('98091e40cab146d9ab3ab13a8cae8e44')
  const notes = (await listNotes(db, id)).map(n => n.text)
  expect(notes).toContain('test note')
  expect(notes).toContain('Re-read the desert chapters.')
  expect(notes).toContain('A shepherd learns to listen to his heart.')
  const hl = await listHighlights(db, id)
  expect(hl.map(h => [h.page, h.note])).toEqual([[31, 'This is like the main message.'], [35, null], [164, null], [null, null]])
})

test("adds the others as physical books with the user's rating", async () => {
  const db = await createTestDb()
  const r = await importNotionBooks(db, snap, ol())
  expect(r.added.sort()).toEqual(['Confessions of Nairobi Men', 'Death of a Dreamer', 'The Alchemist', 'Traction City'])
  expect(await byTitle(db, 'Death of a Dreamer')).toMatchObject({ source: 'physical', rating: 4, pages: 247, status: 'finished', authors: ['M.C. Beaton'], progressPage: 247, finishedOn: '2024-11-16' })
  expect(await byTitle(db, 'Confessions of Nairobi Men')).toMatchObject({ status: 'want', rating: null, finishedOn: null, startedOn: '2025-05-02' })
})

test("bullet highlights and Quotes rows aren't doubled", async () => {
  const db = await createTestDb()
  await importNotionBooks(db, snap, ol())
  const alc = await byTitle(db, 'The Alchemist')
  const hl = await listHighlights(db, alc.id)
  // 3 bullets + 1 Quotes row that no bullet has; the "universe conspires" quote is in both.
  expect(hl).toHaveLength(4)
  const universe = hl.find(h => h.page === 31)!
  expect(universe.createdAt).toBe('2024-01-04T18:00:00.000Z')
  const dod = await byTitle(db, 'Death of a Dreamer')
  expect((await listHighlights(db, dod.id)).map(h => [h.quote, h.page])).toEqual([['Suffering purifies the soul', 105]])
})

test('rerun adds nothing and keeps deletions', async () => {
  const db = await createTestDb()
  await seedAlchemist(db)
  const first = await importNotionBooks(db, snap, ol())
  expect(first.highlights).toBe(6)
  const alc = await byTitle(db, 'The Alchemist')
  const [h] = await listHighlights(db, alc.id)
  const n = (await listNotes(db, alc.id)).find(x => x.text === 'Re-read the desert chapters.')!
  await deleteHighlight(db, alc.id, h!.id)
  await deleteNote(db, alc.id, n.id)
  const before = { books: (await listBooks(db, {})).length, hl: (await listHighlights(db, alc.id)).length, notes: (await listNotes(db, alc.id)).length }
  const again = await importNotionBooks(db, snap, ol())
  expect(again).toMatchObject({ added: [], merged: [], notes: 0, highlights: 0 })
  expect({ books: (await listBooks(db, {})).length, hl: (await listHighlights(db, alc.id)).length, notes: (await listNotes(db, alc.id)).length }).toEqual(before)
})

test('a Notion cover is used only when Open Library has none', async () => {
  const db = await createTestDb()
  const r = await importNotionBooks(db, snap, ol())
  expect((await byTitle(db, 'Death of a Dreamer')).coverRef).toBe('file:notion-10f617ad926c80d4bf9ac0e733a99ce2')
  expect((await byTitle(db, 'Death of a Dreamer')).cover).toBe('/api/images/book-file/notion-10f617ad926c80d4bf9ac0e733a99ce2')
  expect((await byTitle(db, 'Traction City')).coverRef).toBe('openlibrary:555')
  expect(r).toMatchObject({ coversFromNotion: 1, coversFromOpenLibrary: 1 })
})

test("the report lists the book Open Library didn't know", async () => {
  const db = await createTestDb()
  const r = await importNotionBooks(db, snap, ol())
  expect(r.unknownToOpenLibrary).toEqual(['Confessions of Nairobi Men'])
})

test('finished counts finished_on in the range', async () => {
  const db = await createTestDb()
  await importNotionBooks(db, snap, ol())
  expect((await buildReadingSummary(db, '2024-01-01', '2024-01-31')).tiles.finished.value).toBe(1)
  expect((await buildReadingSummary(db, '2024-03-01', '2024-03-31')).tiles.finished.value).toBe(0)
})

test('the job skips without a snapshot and imports one when there is', async () => {
  const db = await createTestDb()
  const dir = mkdtempSync(join(tmpdir(), 'notion-'))
  const prev = process.env.IMPORT_DIR
  process.env.IMPORT_DIR = dir
  try {
    expect((await runJob(db, notionBooks, { fetch: ol(), now: () => new Date() })).stats).toEqual({ skipped: 'no-snapshot' })
    const { mkdirSync } = await import('node:fs')
    mkdirSync(join(dir, 'notion'))
    writeFileSync(join(dir, 'notion', 'book-tracker.json'), JSON.stringify(snapshot))
    const res = await runJob(db, notionBooks, { fetch: ol(), now: () => new Date() })
    expect(res.stats).toMatchObject({ added: expect.arrayContaining(['Traction City']) })
  } finally {
    if (prev === undefined) delete process.env.IMPORT_DIR
    else process.env.IMPORT_DIR = prev
  }
})

test("review: a re-run never overwrites what the dashboard now tracks (the timer's progress)", async () => {
  const db = await createTestDb()
  await importNotionBooks(db, snap, ol())
  const b = await byTitle(db, 'Confessions of Nairobi Men')
  const { startTimer, stopTimer } = await import('../../server/books/timer')
  await startTimer(db, { bookId: b.id, startPage: 0 }, new Date('2026-11-20T17:00:00Z'))
  await stopTimer(db, { endPage: 150 }, new Date('2026-11-20T18:00:00Z'))
  await importNotionBooks(db, snap, ol())
  expect((await getBook(db, b.id))!).toMatchObject({ progressPage: 150, status: 'reading' })
})

test('review: the Notion import is never scheduled, only run by hand', async () => {
  const { scheduledJobs } = await import('../../server/jobs/runner')
  expect(notionBooks.manual).toBe(true)
  expect(scheduledJobs([notionBooks]).map(j => j.name)).toEqual([])
})
