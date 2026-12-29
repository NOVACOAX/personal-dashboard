import { and, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { book, bookHighlight, bookNote, bookSeries, journalLink } from '../db/schema'
import type { KavitaVolume } from '../sources/kavita/volumes'
import { queryRows } from '../lib/sql'
import type { Book, BookHighlight, BookNote, BookSort, BookSource, BookStatus, HighlightColor, JournalFields, JournalState } from '../../shared/types/books'

type BookRow = typeof book.$inferSelect

/** A book's cover as an image route, from `cover_ref`. */
export function coverPath(ref: string | null): string | null {
  if (!ref) return null
  const [kind, id] = ref.split(':')
  if (kind === 'kavita' && id) return `/api/images/kavita-series/${id}`
  if (kind === 'kavita-volume' && id) return `/api/images/kavita-volume/${id}`
  if (kind === 'file' && id) return `/api/images/book-file/${id}`
  if (kind === 'openlibrary' && id) return `/api/images/openlibrary/${id}`
  return null
}

const iso = (d: Date | string) => (d instanceof Date ? d : new Date(d)).toISOString()
function toBook(r: BookRow, lastReadAt?: Date | string | null, seriesTitle?: string | null): Book {
  return {
    id: r.id, source: r.source as BookSource, kavitaSeriesId: r.kavitaSeriesId, kavitaLibraryId: r.kavitaLibraryId, openLibraryKey: r.openLibraryKey,
    seriesId: r.seriesId, seriesIndex: r.seriesIndex, kavitaVolumeId: r.kavitaVolumeId, seriesTitle: seriesTitle ?? null,
    notionPageId: r.notionPageId, startedOn: r.startedOn, finishedOn: r.finishedOn,
    title: r.title, authors: r.authors, year: r.year, pages: r.pages, genres: r.genres, description: r.description, coverRef: r.coverRef,
    status: r.status as BookStatus, rating: r.rating, progressPage: r.progressPage, edited: r.edited ?? {},
    createdAt: iso(r.createdAt), updatedAt: iso(r.updatedAt), lastReadAt: lastReadAt ? iso(lastReadAt) : null, cover: coverPath(r.coverRef),
    journalAuto: r.journalAuto,
  }
}

/** Status from Kavita progress: nothing read, part read, all read. */
export function statusFromProgress(pagesRead: number, pages: number | null): BookStatus {
  if (!pagesRead || pagesRead <= 0) return 'not-started'
  return pages && pagesRead >= pages ? 'finished' : 'reading'
}

export type KavitaSeries = { seriesId: number; libraryId: number | null; title: string; authors: string[]; year: number | null; pages: number | null; genres: string[]; description: string | null; pagesRead: number }

const KEEP_WHEN_EMPTY = new Set(['title', 'authors', 'year', 'pages', 'genres', 'description'])
const isEmpty = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0)

/** Adds or refreshes a Kavita series as a book. A field the user edited (listed in `edited`) is never overwritten. */
export async function upsertKavitaBook(db: Db, s: KavitaSeries): Promise<number> {
  const fromKavita = {
    title: s.title, authors: s.authors, year: s.year, pages: s.pages, genres: s.genres, description: s.description,
    status: statusFromProgress(s.pagesRead, s.pages), progressPage: s.pagesRead || null,
  }
  const [existing] = await db.select().from(book).where(and(eq(book.kavitaSeriesId, s.seriesId), isNull(book.kavitaVolumeId)))
  if (!existing) {
    // Already split into volume books (e.g. Kavita now reports one volume): keep them, add no combined book.
    const [first] = await db.select({ id: book.id }).from(book).where(and(eq(book.kavitaSeriesId, s.seriesId), isNotNull(book.kavitaVolumeId)))
      .orderBy(sql`${book.seriesIndex} nulls last`, book.id).limit(1)
    if (first) return first.id
    const [row] = await db.insert(book).values({
      source: 'kavita', kavitaSeriesId: s.seriesId, kavitaLibraryId: s.libraryId, coverRef: `kavita:${s.seriesId}`, ...fromKavita,
    }).returning({ id: book.id })
    return row!.id
  }
  await db.update(book).set({ kavitaLibraryId: s.libraryId, ...kavitaPatch(existing, fromKavita) }).where(eq(book.id, existing.id))
  return existing.id
}

/** The fields Kavita may change on a book: never one the user edited, and an empty value never clears one the book has. */
function kavitaPatch(existing: BookRow, fromKavita: Record<string, unknown>): Partial<typeof book.$inferInsert> {
  const edited = existing.edited ?? {}
  const patch: Record<string, unknown> = { updatedAt: new Date() }
  for (const [k, v] of Object.entries(fromKavita)) {
    if (edited[k]) continue
    if (KEEP_WHEN_EMPTY.has(k) && isEmpty(v) && !isEmpty((existing as Record<string, unknown>)[k])) continue
    patch[k] = v
  }
  return patch
}

/**
 * A Kavita series of separate books: one `book_series` row, then one book per volume. The old combined book
 * (same series, no volume) becomes the lowest-numbered volume, keeping its id, notes, highlights and edits.
 */
export async function upsertKavitaVolumes(db: Db, s: KavitaSeries, volumes: KavitaVolume[]): Promise<{ seriesId: number; bookIds: number[] }> {
  const seriesValues = { kavitaLibraryId: s.libraryId, title: s.title, authors: s.authors, description: s.description, coverRef: `kavita:${s.seriesId}`, updatedAt: new Date() }
  const [series] = await db.insert(bookSeries).values({ kavitaSeriesId: s.seriesId, ...seriesValues })
    .onConflictDoUpdate({ target: bookSeries.kavitaSeriesId, set: seriesValues }).returning({ id: bookSeries.id })
  const seriesId = series!.id
  const sorted = [...volumes].sort((a, b) => a.number - b.number)
  const [combined] = await db.select().from(book).where(and(eq(book.kavitaSeriesId, s.seriesId), isNull(book.kavitaVolumeId)))
  const bookIds: number[] = []
  for (const [i, v] of sorted.entries()) {
    const fromKavita = {
      title: v.title, authors: s.authors, pages: v.pages || null, genres: s.genres,
      status: statusFromProgress(v.pagesRead, v.pages || null), progressPage: v.pagesRead || null, coverRef: `kavita-volume:${v.volumeId}`,
    }
    const fixed = { source: 'kavita', kavitaSeriesId: s.seriesId, kavitaLibraryId: s.libraryId, kavitaVolumeId: v.volumeId, kavitaChapterIds: v.chapterIds, seriesId, seriesIndex: v.number }
    const [existing] = await db.select().from(book).where(eq(book.kavitaVolumeId, v.volumeId))
    const target = existing ?? (i === 0 ? combined : undefined)
    if (target) {
      await db.update(book).set({ ...fixed, ...kavitaPatch(target, fromKavita) }).where(eq(book.id, target.id))
      bookIds.push(target.id)
    } else {
      const [row] = await db.insert(book).values({ ...fixed, ...fromKavita }).returning({ id: book.id })
      bookIds.push(row!.id)
    }
  }
  return { seriesId, bookIds }
}

export type BookPatch = Partial<{
  title: string; authors: string[]; year: number | null; pages: number | null; genres: string[]; description: string | null
  status: BookStatus; rating: number | null; progressPage: number | null; openLibraryKey: string | null; coverRef: string | null
  journalAuto: boolean
}>

/** Settings of the dashboard's own, not the book's details: changing them isn't an edit the Kavita sync must keep. */
const NOT_EDITS = new Set(['journalAuto'])

/** Changes a book and records each changed field in `edited`, so the Kavita sync leaves it alone from now on. */
export async function updateBook(db: Db, id: number, p: BookPatch, opts: { markEdited?: boolean } = {}): Promise<Book | null> {
  const [existing] = await db.select().from(book).where(eq(book.id, id))
  if (!existing) return null
  const keys = Object.keys(p).filter(k => (p as Record<string, unknown>)[k] !== undefined)
  const edited = { ...(existing.edited ?? {}) }
  if (opts.markEdited !== false) for (const k of keys) if (!NOT_EDITS.has(k)) edited[k] = true
  const [row] = await db.update(book).set({ ...p, edited, updatedAt: new Date() }).where(eq(book.id, id)).returning()
  return toBook(row!)
}

export type NewPhysical = {
  title: string; authors?: string[]; year?: number | null; pages?: number | null; genres?: string[]; description?: string | null
  openLibraryKey?: string | null; coverRef?: string | null; status?: BookStatus; rating?: number | null; progressPage?: number | null
  notionPageId?: string | null; startedOn?: string | null; finishedOn?: string | null
}
export async function createPhysicalBook(db: Db, b: NewPhysical): Promise<Book> {
  const [row] = await db.insert(book).values({
    source: 'physical', title: b.title, authors: b.authors ?? [], year: b.year ?? null, pages: b.pages ?? null, genres: b.genres ?? [],
    description: b.description ?? null, openLibraryKey: b.openLibraryKey ?? null, coverRef: b.coverRef ?? null, status: b.status ?? 'not-started',
    rating: b.rating ?? null, progressPage: b.progressPage ?? null, notionPageId: b.notionPageId ?? null, startedOn: b.startedOn ?? null, finishedOn: b.finishedOn ?? null,
  }).returning()
  return toBook(row!)
}

export async function deleteBook(db: Db, id: number): Promise<boolean> {
  return (await db.delete(book).where(eq(book.id, id)).returning({ id: book.id })).length > 0
}

/**
 * Whether reading event `e` belongs to book `<b>`:
 * - a timer session by its book id;
 * - a Kavita session of a split series by the chapters it read (each volume book holds its chapter ids), to the one
 *   volume holding most of them;
 * - any other Kavita session (no chapter ids, or none matching) by series, to the series' first book;
 * - a session from Hearth's reader the same way as a Kavita one (its chapter is in `chapterIds`).
 */
export function bookOfReadingEvent(b: string) {
  const t = sql.raw(b)
  const chapters = sql`array(select jsonb_array_elements_text(case when jsonb_typeof(e.data->'chapterIds') = 'array' then e.data->'chapterIds' else '[]'::jsonb end)::int)`
  // Exactly one book per session, so a session reading chapters of two volumes counts once: the volume with the most
  // of its chapters, then the first in the series.
  return sql`(
    (e.source = 'book' and ${t}.id = (e.data->>'bookId')::int)
    or (e.source in ('kavita', 'hearth') and ${t}.id = (
      select bv.id from book bv where bv.kavita_series_id = (e.data->>'seriesId')::int
      order by cardinality(array(select unnest(bv.kavita_chapter_ids) intersect select unnest(${chapters}))) desc, bv.series_index nulls last, bv.id
      limit 1
    ))
  )`
}

/** Last time a reading session of each book ended. */
const LAST_READ = sql`(
  select max(coalesce(e.end_at, e.start_at)) from event e
  where e.kind = 'reading' and e.source in ('kavita', 'book', 'hearth') and ${bookOfReadingEvent('book')}
)`

export async function getBook(db: Db, id: number): Promise<Book | null> {
  const [row] = await db.select({ b: book, last: sql<Date | string | null>`${LAST_READ}`, series: bookSeries.title }).from(book)
    .leftJoin(bookSeries, eq(bookSeries.id, book.seriesId)).where(eq(book.id, id))
  return row ? toBook(row.b, row.last, row.series) : null
}

export async function listBooks(db: Db, q: { status?: BookStatus; source?: BookSource; sort?: BookSort }): Promise<Book[]> {
  const where = and(q.status ? eq(book.status, q.status) : undefined, q.source ? eq(book.source, q.source) : undefined)
  const order = q.sort === 'title' ? sql`lower(${book.title})`
    : q.sort === 'author' ? sql`lower(coalesce(${book.authors}[1], '')), lower(${book.title})`
      : q.sort === 'rating' ? sql`${book.rating} desc nulls last, lower(${book.title})`
        : sql`${LAST_READ} desc nulls last, ${book.updatedAt} desc`
  const rows = await db.select({ b: book, last: sql<Date | string | null>`${LAST_READ}`, series: bookSeries.title }).from(book)
    .leftJoin(bookSeries, eq(bookSeries.id, book.seriesId)).where(where).orderBy(order)
  return rows.map(r => toBook(r.b, r.last, r.series))
}

type LinkRow = { state: string; error: string | null } | null

/** Where an item stands with Chirp: edited there wins (the dashboard never touches it again), then its switch, then the link. */
export function journalFields(journal: boolean | null, journalAuto: boolean, link: LinkRow): JournalFields {
  let journalState: JournalState
  if (link?.state === 'edited-in-chirp') journalState = 'edited-in-chirp'
  else if (!(journal ?? journalAuto)) journalState = 'off'
  else journalState = link?.state === 'sent' ? 'sent' : 'pending'
  return { journal, journalState, ...(journalState === 'pending' && link?.error ? { journalError: link.error } : {}) }
}

const noteOf = (r: typeof bookNote.$inferSelect, journalAuto = false, link: LinkRow = null): BookNote => ({
  id: r.id, bookId: r.bookId, text: r.text, createdAt: iso(r.createdAt), ...journalFields(r.journal, journalAuto, link),
})
const hlOf = (r: typeof bookHighlight.$inferSelect, journalAuto = false, link: LinkRow = null): BookHighlight => ({
  id: r.id, bookId: r.bookId, quote: r.quote, page: r.page, chapter: r.chapter, color: r.color as HighlightColor | null, note: r.note, createdAt: iso(r.createdAt),
  ...journalFields(r.journal, journalAuto, link),
})

/** The book's switch and each item's link, to finish notes or highlights read on their own. */
async function journalContext(db: Db, bookId: number, kind: 'note' | 'highlight', ids: number[]) {
  const [b] = await db.select({ journalAuto: book.journalAuto }).from(book).where(eq(book.id, bookId))
  const links = ids.length
    ? await db.select({ itemId: journalLink.itemId, state: journalLink.state, error: journalLink.error }).from(journalLink)
      .where(and(eq(journalLink.itemKind, kind), inArray(journalLink.itemId, ids)))
    : []
  const byId = new Map(links.map(l => [l.itemId, { state: l.state, error: l.error }]))
  return { journalAuto: b?.journalAuto ?? false, link: (id: number) => byId.get(id) ?? null }
}
async function notesOut(db: Db, bookId: number, rows: (typeof bookNote.$inferSelect)[]): Promise<BookNote[]> {
  const c = await journalContext(db, bookId, 'note', rows.map(r => r.id))
  return rows.map(r => noteOf(r, c.journalAuto, c.link(r.id)))
}
async function highlightsOut(db: Db, bookId: number, rows: (typeof bookHighlight.$inferSelect)[]): Promise<BookHighlight[]> {
  const c = await journalContext(db, bookId, 'highlight', rows.map(r => r.id))
  return rows.map(r => hlOf(r, c.journalAuto, c.link(r.id)))
}

/** `sourceId` and `createdAt` are for imports (e.g. Notion), so a re-import can skip what it added before. */
export type ImportedRow = { sourceId?: string | null; createdAt?: Date }
export async function addNote(db: Db, bookId: number, text: string, o: ImportedRow = {}): Promise<BookNote> {
  const [row] = await db.insert(bookNote).values({ bookId, text, sourceId: o.sourceId ?? null, ...(o.createdAt ? { createdAt: o.createdAt } : {}) }).returning()
  return (await notesOut(db, bookId, [row!]))[0]!
}
export async function findNoteBySource(db: Db, bookId: number, sourceId: string): Promise<BookNote | null> {
  const [row] = await db.select().from(bookNote).where(and(eq(bookNote.bookId, bookId), eq(bookNote.sourceId, sourceId)))
  return row ? (await notesOut(db, bookId, [row]))[0]! : null
}
export async function listNotes(db: Db, bookId: number): Promise<BookNote[]> {
  return notesOut(db, bookId, await db.select().from(bookNote).where(and(eq(bookNote.bookId, bookId), isNull(bookNote.deletedAt))).orderBy(sql`${bookNote.createdAt} desc`))
}
/** Switches one note to Chirp Journal on (true), off (false), or back to following its book (null). */
export async function setNoteJournal(db: Db, bookId: number, id: number, journal: boolean | null): Promise<BookNote | null> {
  const [row] = await db.update(bookNote).set({ journal }).where(and(eq(bookNote.id, id), eq(bookNote.bookId, bookId), isNull(bookNote.deletedAt))).returning()
  return row ? (await notesOut(db, bookId, [row]))[0]! : null
}
/** Soft-deletes a note. False when it's not this book's, or already deleted. */
export async function deleteNote(db: Db, bookId: number, id: number): Promise<boolean> {
  return (await db.update(bookNote).set({ deletedAt: new Date() })
    .where(and(eq(bookNote.id, id), eq(bookNote.bookId, bookId), isNull(bookNote.deletedAt))).returning({ id: bookNote.id })).length > 0
}
/** Undoes a delete: the same row comes back. A note that isn't deleted comes back unchanged. */
export async function restoreNote(db: Db, bookId: number, id: number): Promise<BookNote | null> {
  await db.update(bookNote).set({ deletedAt: null }).where(and(eq(bookNote.id, id), eq(bookNote.bookId, bookId), isNotNull(bookNote.deletedAt)))
  const [row] = await db.select().from(bookNote).where(and(eq(bookNote.id, id), eq(bookNote.bookId, bookId)))
  return row ? (await notesOut(db, bookId, [row]))[0]! : null
}

export type HighlightInput = { quote: string; page?: number | null; chapter?: string | null; color?: HighlightColor | null; note?: string | null; journal?: boolean | null }
export async function addHighlight(db: Db, bookId: number, h: HighlightInput, o: ImportedRow = {}): Promise<BookHighlight> {
  const [row] = await db.insert(bookHighlight).values({
    bookId, quote: h.quote, page: h.page ?? null, chapter: h.chapter ?? null, color: h.color ?? null, note: h.note ?? null,
    sourceId: o.sourceId ?? null, ...(o.createdAt ? { createdAt: o.createdAt } : {}),
  }).returning()
  return (await highlightsOut(db, bookId, [row!]))[0]!
}
export async function listHighlights(db: Db, bookId: number): Promise<BookHighlight[]> {
  return highlightsOut(db, bookId, await db.select().from(bookHighlight).where(and(eq(bookHighlight.bookId, bookId), isNull(bookHighlight.deletedAt))).orderBy(sql`${bookHighlight.page} nulls last, ${bookHighlight.createdAt}`))
}
export async function updateHighlight(db: Db, bookId: number, id: number, h: Partial<HighlightInput>): Promise<BookHighlight | null> {
  const [row] = await db.update(bookHighlight).set(h).where(and(eq(bookHighlight.id, id), eq(bookHighlight.bookId, bookId), isNull(bookHighlight.deletedAt))).returning()
  return row ? (await highlightsOut(db, bookId, [row]))[0]! : null
}
/** Soft-deletes a highlight. False when it's not this book's, or already deleted. */
export async function deleteHighlight(db: Db, bookId: number, id: number): Promise<boolean> {
  return (await db.update(bookHighlight).set({ deletedAt: new Date() })
    .where(and(eq(bookHighlight.id, id), eq(bookHighlight.bookId, bookId), isNull(bookHighlight.deletedAt))).returning({ id: bookHighlight.id })).length > 0
}
export async function restoreHighlight(db: Db, bookId: number, id: number): Promise<BookHighlight | null> {
  await db.update(bookHighlight).set({ deletedAt: null }).where(and(eq(bookHighlight.id, id), eq(bookHighlight.bookId, bookId), isNotNull(bookHighlight.deletedAt)))
  const [row] = await db.select().from(bookHighlight).where(and(eq(bookHighlight.id, id), eq(bookHighlight.bookId, bookId)))
  return row ? (await highlightsOut(db, bookId, [row]))[0]! : null
}

/** Counts for the library filters. */
export async function bookCounts(db: Db): Promise<{ all: number; kavita: number; physical: number; want: number }> {
  const [r] = await queryRows<{ all: number; kavita: number; physical: number; want: number }>(db, sql`
    select count(*)::int as all, count(*) filter (where source = 'kavita')::int as kavita,
      count(*) filter (where source = 'physical')::int as physical, count(*) filter (where status = 'want')::int as want from book`)
  return r ?? { all: 0, kavita: 0, physical: 0, want: 0 }
}
