export type BookStatus = 'not-started' | 'reading' | 'finished' | 'want' | 'stopped'
export const BOOK_STATUSES: BookStatus[] = ['not-started', 'reading', 'finished', 'want', 'stopped']
export type BookSource = 'kavita' | 'physical'
export type HighlightColor = 'amber' | 'green' | 'pink' | 'blue'
export const HIGHLIGHT_COLORS: HighlightColor[] = ['amber', 'green', 'pink', 'blue']
export type BookSort = 'recent' | 'title' | 'author' | 'rating'
export type LibraryView = 'books' | 'series'

export type Book = {
  id: number
  source: BookSource
  kavitaSeriesId: number | null
  kavitaLibraryId: number | null
  /** A volume of a split Kavita series: its series, number in it, and Kavita volume id. */
  seriesId: number | null
  seriesIndex: number | null
  kavitaVolumeId: number | null
  seriesTitle?: string | null
  /** From the Notion Book Tracker import; dates are YYYY-MM-DD. */
  notionPageId: string | null
  startedOn: string | null
  finishedOn: string | null
  openLibraryKey: string | null
  title: string
  authors: string[]
  year: number | null
  pages: number | null
  genres: string[]
  description: string | null
  coverRef: string | null
  status: BookStatus
  rating: number | null
  progressPage: number | null
  edited: Record<string, true>
  createdAt: string
  updatedAt: string
  /** When a reading session of this book last ended (Kavita or timer), or null. */
  lastReadAt?: string | null
  /** `/api/images/...` path of the cover, or null. */
  cover?: string | null
  /** Send every note and highlight to Chirp Journal (each can override it). */
  journalAuto: boolean
}

/**
 * Where a note or highlight stands with Chirp Journal: 'off' (its switch is off), 'pending' (to be sent, or the last
 * try failed: see `journalError`), 'sent' (in the journal), 'edited-in-chirp' (changed in Chirp, left alone since).
 */
export type JournalState = 'off' | 'pending' | 'sent' | 'edited-in-chirp'
/** `journal`: the item's own switch; null follows the book's `journalAuto`. */
export type JournalFields = { journal: boolean | null; journalState: JournalState; journalError?: string | null }

export type BookNote = { id: number; bookId: number; text: string; createdAt: string } & JournalFields
export type BookHighlight = { id: number; bookId: number; quote: string; page: number | null; chapter: string | null; color: HighlightColor | null; note: string | null; createdAt: string } & JournalFields

/** A split Kavita series (e.g. Goosebumps) across its books. `pagesRead` counts a finished book's pages whole. */
export type SeriesSummary = { id: number; title: string; authors: string[]; cover: string | null; books: number; finished: number; pages: number; pagesRead: number; lastReadAt: string | null }
export type SeriesDetail = SeriesSummary & { description: string | null; items: Book[] }
