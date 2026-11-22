import type { Db } from '../db/client'
import { type OpenLibraryHit, searchBook, work, workDescription } from '../sources/openlibrary/client'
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

/** A title folded for comparing: lower case, no diacritics or punctuation, no subtitle, no leading "the/a/an". */
export function foldTitle(t: string): string {
  return foldWords(t.split(':')[0] ?? '').replace(/^(the|a|an) /, '')
}
/** Lower case, diacritics removed, punctuation to spaces, spaces collapsed. */
export function foldWords(t: string): string {
  return t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}
const lastName = (author: string) => foldWords(author).split(' ').pop() ?? ''

/** The Open Library hit that is this book: same title (or one starts with the other) and, when known, the author's last name. */
export function bestMatch(b: { title: string; authors: string[] }, hits: OpenLibraryHit[]): OpenLibraryHit | null {
  const title = foldTitle(b.title)
  const last = b.authors[0] ? lastName(b.authors[0]) : ''
  const ok = hits.filter((h) => {
    const t = foldTitle(h.title)
    if (!t || !title || !(t === title || t.startsWith(title) || title.startsWith(t))) return false
    if (!last) return true
    return h.authors.some(a => foldWords(a).split(' ').includes(last))
  })
  return ok.find(h => h.coverId) ?? ok[0] ?? null
}

export type FillResult = { book: Book; matched: boolean; filled: string[] }

/**
 * Fills only the empty fields of a book from its Open Library match (title and first author).
 * Never Kavita's page count. Not marked as edited: the Kavita sync never clears a value with an empty one.
 */
export async function fillFromOpenLibrary(db: Db, id: number, fetchFn: typeof fetch = fetch): Promise<FillResult | null> {
  const b = await getBook(db, id)
  if (!b) return null
  const hit = bestMatch(b, await searchBook({ title: b.title, author: b.authors[0] }, fetchFn))
  if (!hit) return { book: b, matched: false, filled: [] }
  const patch: BookPatch = {}
  const filled: string[] = []
  if (!b.openLibraryKey) { patch.openLibraryKey = hit.key; filled.push('openLibraryKey') }
  if (!b.authors.length && hit.authors.length) { patch.authors = hit.authors; filled.push('authors') }
  if (b.year === null && hit.year) { patch.year = hit.year; filled.push('year') }
  if (b.source !== 'kavita' && b.pages === null && hit.pages) { patch.pages = hit.pages; filled.push('pages') }
  if (!b.genres.length && hit.subjects.length) { patch.genres = hit.subjects.slice(0, GENRES); filled.push('genres') }
  if (!b.coverRef && hit.coverId) { patch.coverRef = `openlibrary:${hit.coverId}`; filled.push('cover') }
  if (!b.description) {
    const d = await workDescription(hit.key, fetchFn).catch(() => null)
    if (d) { patch.description = d; filled.push('description') }
  }
  if (!filled.length) return { book: b, matched: true, filled }
  const book = (await updateBook(db, id, patch, { markEdited: false }))!
  return { book: { ...book, lastReadAt: b.lastReadAt }, matched: true, filled }
}
