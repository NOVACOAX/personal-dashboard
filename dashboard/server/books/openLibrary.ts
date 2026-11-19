import type { Db } from '../db/client'
import { search, work, workDescription } from '../sources/openlibrary/client'
import type { Book, BookStatus } from '../../shared/types/books'
import { type BookPatch, createPhysicalBook, getBook, updateBook } from './store'

const GENRES = 5

export type NewPhysicalBook = {
  source: 'physical'; title: string; authors?: string[]; year?: number | null; pages?: number | null
  openLibraryKey?: string | null; coverId?: number | null; status?: Extract<BookStatus, 'want' | 'not-started'>
}

/** A physical book, with its description and first five subjects from Open Library when it came from a search. */
export async function addFromOpenLibrary(db: Db, b: NewPhysicalBook, fetchFn: typeof fetch = fetch): Promise<Book> {
  let description: string | null = null
  let genres: string[] = []
  if (b.openLibraryKey) {
    const w = await work(b.openLibraryKey, fetchFn).catch(() => null)
    description = w?.description ?? null
    genres = (w?.subjects ?? []).slice(0, GENRES)
  }
  return createPhysicalBook(db, {
    title: b.title, authors: b.authors ?? [], year: b.year ?? null, pages: b.pages ?? null, genres, description,
    openLibraryKey: b.openLibraryKey ?? null, coverRef: b.coverId ? `openlibrary:${b.coverId}` : null, status: b.status ?? 'not-started',
  })
}

/** Fills only the empty fields of a book from the best Open Library match for its title and first author. */
export async function fillFromOpenLibrary(db: Db, id: number, fetchFn: typeof fetch = fetch): Promise<Book | null> {
  const b = await getBook(db, id)
  if (!b) return null
  const [hit] = await search([b.title, b.authors[0]].filter(Boolean).join(' '), fetchFn)
  if (!hit) return b
  const patch: BookPatch = {}
  if (!b.authors.length && hit.authors.length) patch.authors = hit.authors
  if (b.year === null && hit.year) patch.year = hit.year
  if (b.pages === null && hit.pages) patch.pages = hit.pages
  if (!b.genres.length && hit.subjects.length) patch.genres = hit.subjects.slice(0, GENRES)
  if (!b.openLibraryKey) patch.openLibraryKey = hit.key
  if (!b.coverRef && hit.coverId) patch.coverRef = `openlibrary:${hit.coverId}`
  if (!b.description) {
    const d = await workDescription(hit.key, fetchFn).catch(() => null)
    if (d) patch.description = d
  }
  // Marked as edited, so the nightly Kavita sync (which has nothing for these fields) doesn't clear them.
  return Object.keys(patch).length ? updateBook(db, id, patch) : b
}
