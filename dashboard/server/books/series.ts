import { eq } from 'drizzle-orm'
import type { Db } from '../db/client'
import { bookSeries } from '../db/schema'
import type { Book, SeriesDetail, SeriesSummary } from '../../shared/types/books'
import { coverPath, listBooks } from './store'

type SeriesRow = typeof bookSeries.$inferSelect

function summarise(s: SeriesRow, items: Book[]): SeriesSummary {
  const last = items.map(b => b.lastReadAt).filter((x): x is string => !!x).sort().at(-1) ?? null
  return {
    id: s.id, title: s.title, authors: s.authors, cover: coverPath(s.coverRef),
    books: items.length,
    finished: items.filter(b => b.status === 'finished').length,
    pages: items.reduce((a, b) => a + (b.pages ?? 0), 0),
    pagesRead: items.reduce((a, b) => a + (b.status === 'finished' ? (b.pages ?? b.progressPage ?? 0) : (b.progressPage ?? 0)), 0),
    lastReadAt: last,
  }
}

const byIndex = (a: Book, b: Book) => (a.seriesIndex ?? 0) - (b.seriesIndex ?? 0) || a.id - b.id

/** Every split series that has books, by title. */
export async function listSeries(db: Db): Promise<SeriesSummary[]> {
  const [rows, books] = await Promise.all([db.select().from(bookSeries), listBooks(db, {})])
  return rows
    .map(s => ({ s, items: books.filter(b => b.seriesId === s.id) }))
    .filter(x => x.items.length > 0)
    .map(x => summarise(x.s, x.items))
    .sort((a, b) => a.title.localeCompare(b.title))
}

export async function getSeries(db: Db, id: number): Promise<SeriesDetail | null> {
  const [s] = await db.select().from(bookSeries).where(eq(bookSeries.id, id))
  if (!s) return null
  const items = (await listBooks(db, {})).filter(b => b.seriesId === id).sort(byIndex)
  return { ...summarise(s, items), description: s.description, items }
}
