import type { Book, BookHighlight } from './books'

export type Compared<T> = { value: T; previous: T }

export type ReadingDay = {
  date: string; kavitaMin: number; physicalMin: number; pages: number; sessions: number
  kavitaPages: number; physicalPages: number; kavitaSessions: number; physicalSessions: number
  books: { title: string; minutes: number; pages: number }[] }

export type ReadingSummary = {
  tiles: {
    minutes: Compared<number>
    sessions: Compared<number>
    pages: Compared<number>
    /** Books marked finished whose last session falls in the period. */
    finished: Compared<number>
    /** Different books read in the period. */
    readingNow: Compared<number>
    /** Days in a row with reading, up to the period's last day (or the day before it). */
    streakDays: Compared<number>
    bestStreak: Compared<number>
  }
  byDate: ReadingDay[]
  /** 365 days up to the period's last day. */
  yearHeat: { date: string; minutes: number }[]
  genres: { name: string; books: number }[]
  authors: { name: string; minutes: number }[]
  split: { books: { kavita: number; physical: number }; minutes: { kavita: number; physical: number } }
  /** Whether Kavita has ever recorded a session (for the empty state). */
  kavitaHasSessions: boolean
}

export type BookSession = { at: string; end: string | null; minutes: number; pages: number; medium: 'kavita' | 'physical' }
export type BookDetail = {
  book: Book
  sessions: BookSession[]
  stats: { minutes: number; sessions: number; pages: number; pagesPerHour: number | null; startedAt: string | null; lastReadAt: string | null; highlights: number }
  highlights: BookHighlight[]
  /** Chirp Journal is connected: the page shows its send-to-journal switches. */
  journalConnected: boolean
}
