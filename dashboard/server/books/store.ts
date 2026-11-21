import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { book, bookHighlight, bookNote } from '../db/schema'
import { queryRows } from '../lib/sql'
import type { Book, BookHighlight, BookNote, BookSort, BookSource, BookStatus, HighlightColor } from '../../shared/types/books'

type BookRow = typeof book.$inferSelect

/** A book's cover as an image route, from `cover_ref`. */
export function coverPath(ref: string | null): string | null {
  if (!ref) return null
  const [kind, id] = ref.split(':')
  if (kind === 'kavita' && id) return `/api/images/kavita-series/${id}`
  if (kind === 'openlibrary' && id) return `/api/images/openlibrary/${id}`
  return null
}

const iso = (d: Date | string) => (d instanceof Date ? d : new Date(d)).toISOString()
function toBook(r: BookRow, lastReadAt?: Date | string | null): Book {
  return {
    id: r.id, source: r.source as BookSource, kavitaSeriesId: r.kavitaSeriesId, kavitaLibraryId: r.kavitaLibraryId, openLibraryKey: r.openLibraryKey,
    title: r.title, authors: r.authors, year: r.year, pages: r.pages, genres: r.genres, description: r.description, coverRef: r.coverRef,
    status: r.status as BookStatus, rating: r.rating, progressPage: r.progressPage, edited: r.edited ?? {},
    createdAt: iso(r.createdAt), updatedAt: iso(r.updatedAt), lastReadAt: lastReadAt ? iso(lastReadAt) : null, cover: coverPath(r.coverRef),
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
  const [existing] = await db.select().from(book).where(eq(book.kavitaSeriesId, s.seriesId))
  if (!existing) {
    const [row] = await db.insert(book).values({
      source: 'kavita', kavitaSeriesId: s.seriesId, kavitaLibraryId: s.libraryId, coverRef: `kavita:${s.seriesId}`, ...fromKavita,
    }).returning({ id: book.id })
    return row!.id
  }
  const edited = existing.edited ?? {}
  const patch: Partial<typeof book.$inferInsert> = { kavitaLibraryId: s.libraryId, updatedAt: new Date() }
  for (const [k, v] of Object.entries(fromKavita) as [keyof typeof fromKavita, unknown][]) {
    if (edited[k]) continue
    // An empty value from Kavita never clears one the book has (e.g. filled from Open Library).
    if (KEEP_WHEN_EMPTY.has(k) && isEmpty(v) && !isEmpty((existing as Record<string, unknown>)[k])) continue
    ;(patch as Record<string, unknown>)[k] = v
  }
  await db.update(book).set(patch).where(eq(book.id, existing.id))
  return existing.id
}

export type BookPatch = Partial<{
  title: string; authors: string[]; year: number | null; pages: number | null; genres: string[]; description: string | null
  status: BookStatus; rating: number | null; progressPage: number | null; openLibraryKey: string | null; coverRef: string | null
}>

/** Changes a book and records each changed field in `edited`, so the Kavita sync leaves it alone from now on. */
export async function updateBook(db: Db, id: number, p: BookPatch, opts: { markEdited?: boolean } = {}): Promise<Book | null> {
  const [existing] = await db.select().from(book).where(eq(book.id, id))
  if (!existing) return null
  const keys = Object.keys(p).filter(k => (p as Record<string, unknown>)[k] !== undefined)
  const edited = { ...(existing.edited ?? {}) }
  if (opts.markEdited !== false) for (const k of keys) edited[k] = true
  const [row] = await db.update(book).set({ ...p, edited, updatedAt: new Date() }).where(eq(book.id, id)).returning()
  return toBook(row!)
}

export async function createPhysicalBook(db: Db, b: { title: string; authors?: string[]; year?: number | null; pages?: number | null; genres?: string[]; description?: string | null; openLibraryKey?: string | null; coverRef?: string | null; status?: BookStatus }): Promise<Book> {
  const [row] = await db.insert(book).values({
    source: 'physical', title: b.title, authors: b.authors ?? [], year: b.year ?? null, pages: b.pages ?? null, genres: b.genres ?? [],
    description: b.description ?? null, openLibraryKey: b.openLibraryKey ?? null, coverRef: b.coverRef ?? null, status: b.status ?? 'not-started',
  }).returning()
  return toBook(row!)
}

export async function deleteBook(db: Db, id: number): Promise<boolean> {
  return (await db.delete(book).where(eq(book.id, id)).returning({ id: book.id })).length > 0
}

/** Last time a reading session of each book ended: Kavita sessions by series id, timer sessions by book id. */
const LAST_READ = sql`(
  select max(coalesce(e.end_at, e.start_at)) from event e
  where (e.source = 'kavita' and e.kind = 'reading' and (e.data->>'seriesId')::int = book.kavita_series_id)
     or (e.source = 'book' and e.kind = 'reading' and (e.data->>'bookId')::int = book.id)
)`

export async function getBook(db: Db, id: number): Promise<Book | null> {
  const [row] = await db.select({ b: book, last: sql<Date | string | null>`${LAST_READ}` }).from(book).where(eq(book.id, id))
  return row ? toBook(row.b, row.last) : null
}

export async function listBooks(db: Db, q: { status?: BookStatus; source?: BookSource; sort?: BookSort }): Promise<Book[]> {
  const where = and(q.status ? eq(book.status, q.status) : undefined, q.source ? eq(book.source, q.source) : undefined)
  const order = q.sort === 'title' ? sql`lower(${book.title})`
    : q.sort === 'author' ? sql`lower(coalesce(${book.authors}[1], '')), lower(${book.title})`
      : q.sort === 'rating' ? sql`${book.rating} desc nulls last, lower(${book.title})`
        : sql`${LAST_READ} desc nulls last, ${book.updatedAt} desc`
  const rows = await db.select({ b: book, last: sql<Date | string | null>`${LAST_READ}` }).from(book).where(where).orderBy(order)
  return rows.map(r => toBook(r.b, r.last))
}

const noteOf = (r: typeof bookNote.$inferSelect): BookNote => ({ id: r.id, bookId: r.bookId, text: r.text, createdAt: iso(r.createdAt) })
const hlOf = (r: typeof bookHighlight.$inferSelect): BookHighlight => ({
  id: r.id, bookId: r.bookId, quote: r.quote, page: r.page, chapter: r.chapter, color: r.color as HighlightColor | null, note: r.note, createdAt: iso(r.createdAt),
})

export async function addNote(db: Db, bookId: number, text: string): Promise<BookNote> {
  const [row] = await db.insert(bookNote).values({ bookId, text }).returning()
  return noteOf(row!)
}
export async function listNotes(db: Db, bookId: number): Promise<BookNote[]> {
  return (await db.select().from(bookNote).where(and(eq(bookNote.bookId, bookId), isNull(bookNote.deletedAt))).orderBy(sql`${bookNote.createdAt} desc`)).map(noteOf)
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
  return row ? noteOf(row) : null
}

export type HighlightInput = { quote: string; page?: number | null; chapter?: string | null; color?: HighlightColor | null; note?: string | null }
export async function addHighlight(db: Db, bookId: number, h: HighlightInput): Promise<BookHighlight> {
  const [row] = await db.insert(bookHighlight).values({ bookId, quote: h.quote, page: h.page ?? null, chapter: h.chapter ?? null, color: h.color ?? null, note: h.note ?? null }).returning()
  return hlOf(row!)
}
export async function listHighlights(db: Db, bookId: number): Promise<BookHighlight[]> {
  return (await db.select().from(bookHighlight).where(and(eq(bookHighlight.bookId, bookId), isNull(bookHighlight.deletedAt))).orderBy(sql`${bookHighlight.page} nulls last, ${bookHighlight.createdAt}`)).map(hlOf)
}
export async function updateHighlight(db: Db, bookId: number, id: number, h: Partial<HighlightInput>): Promise<BookHighlight | null> {
  const [row] = await db.update(bookHighlight).set(h).where(and(eq(bookHighlight.id, id), eq(bookHighlight.bookId, bookId), isNull(bookHighlight.deletedAt))).returning()
  return row ? hlOf(row) : null
}
/** Soft-deletes a highlight. False when it's not this book's, or already deleted. */
export async function deleteHighlight(db: Db, bookId: number, id: number): Promise<boolean> {
  return (await db.update(bookHighlight).set({ deletedAt: new Date() })
    .where(and(eq(bookHighlight.id, id), eq(bookHighlight.bookId, bookId), isNull(bookHighlight.deletedAt))).returning({ id: bookHighlight.id })).length > 0
}
export async function restoreHighlight(db: Db, bookId: number, id: number): Promise<BookHighlight | null> {
  await db.update(bookHighlight).set({ deletedAt: null }).where(and(eq(bookHighlight.id, id), eq(bookHighlight.bookId, bookId), isNotNull(bookHighlight.deletedAt)))
  const [row] = await db.select().from(bookHighlight).where(and(eq(bookHighlight.id, id), eq(bookHighlight.bookId, bookId)))
  return row ? hlOf(row) : null
}

/** Counts for the library filters. */
export async function bookCounts(db: Db): Promise<{ all: number; kavita: number; physical: number; want: number }> {
  const [r] = await queryRows<{ all: number; kavita: number; physical: number; want: number }>(db, sql`
    select count(*)::int as all, count(*) filter (where source = 'kavita')::int as kavita,
      count(*) filter (where source = 'physical')::int as physical, count(*) filter (where status = 'want')::int as want from book`)
  return r ?? { all: 0, kavita: 0, physical: 0, want: 0 }
}
