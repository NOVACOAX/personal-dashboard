export type BookStatus = 'not-started' | 'reading' | 'finished' | 'want' | 'stopped'
export const BOOK_STATUSES: BookStatus[] = ['not-started', 'reading', 'finished', 'want', 'stopped']
export type BookSource = 'kavita' | 'physical'
export type HighlightColor = 'amber' | 'green' | 'pink' | 'blue'
export const HIGHLIGHT_COLORS: HighlightColor[] = ['amber', 'green', 'pink', 'blue']
export type BookSort = 'recent' | 'title' | 'author' | 'rating'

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
}

export type BookNote = { id: number; bookId: number; text: string; createdAt: string }
export type BookHighlight = { id: number; bookId: number; quote: string; page: number | null; chapter: string | null; color: HighlightColor | null; note: string | null; createdAt: string }
