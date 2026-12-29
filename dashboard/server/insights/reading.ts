import { sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { bookOfReadingEvent, getBook, listHighlights } from '../books/store'
import { addDays, localDate, startOfLocalDay } from '../lib/dates'
import { queryRows } from '../lib/sql'
import { previousRange, rangeWindow } from '../places/range'
import { datesBetween } from './coding/range'
import { withoutKavitaOverlap } from './readingOverlap'
import type { BookDetail, ReadingDay, ReadingSummary } from '../../shared/types/reading'
import { getSourceConfig } from '../lib/sourceConfig'

type Row = {
  source: string; start_at: Date | string; end_at: Date | string | null; data: Record<string, unknown>
  book_id: number | null; title: string | null; authors: string[] | null; genres: string[] | null; status: string | null; book_source: string | null
}
type S = {
  start: Date; end: Date | null; min: number; pages: number; medium: 'kavita' | 'physical'; bookKey: string; bookId: number | null; title: string
  authors: string[]; genres: string[]; finished: boolean; source: string; seriesId: number | null
}

const asDate = (v: Date | string) => (v instanceof Date ? v : new Date(v))
const round1 = (n: number) => Math.round(n * 10) / 10
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0)
/** How far before a window a session can start and still reach into it (Hearth's longest is 12 h). */
const LOOKBACK_MS = 12 * 3600_000

/**
 * Reading sessions starting in [from, to), each with its book when one matches: Kavita's, the paper-book timer's and
 * Hearth's reader's, with Hearth's counted only where Kavita has no session of the same series (`readingOverlap.ts`).
 */
async function loadSessions(db: Db, from: Date, to: Date, bookId?: number): Promise<S[]> {
  // Kavita sessions that started a little before `from` can still cover Hearth time inside the window.
  const rows = await queryRows<Row>(db, sql`
    select e.source, e.start_at, e.end_at, e.data, b.id as book_id, b.title, b.authors, b.genres, b.status, b.source as book_source
    from event e
    left join book b on ${bookOfReadingEvent('b')}
    where e.kind = 'reading' and e.source in ('kavita', 'book', 'hearth')
      and e.start_at >= ${new Date(from.getTime() - LOOKBACK_MS).toISOString()} and e.start_at < ${to.toISOString()}
    order by e.start_at`)
  const all = rows.map((r): S => {
    const start = asDate(r.start_at)
    const end = r.end_at ? asDate(r.end_at) : null
    const d = r.data
    const medium = r.source === 'book' ? 'physical' as const : 'kavita' as const
    const min = medium === 'kavita' && d.durationSec !== undefined ? num(d.durationSec) / 60 : end ? Math.max(0, end.getTime() - start.getTime()) / 60_000 : 0
    const title = r.title ?? (typeof d.seriesName === 'string' ? d.seriesName : typeof d.title === 'string' ? d.title : 'Unknown book')
    return {
      start, end, min, pages: num(d.pagesRead), medium,
      bookKey: r.book_id !== null ? `b${r.book_id}` : `${medium}:${title}`, bookId: r.book_id, title,
      authors: r.authors ?? [], genres: r.genres ?? [], finished: r.status === 'finished',
      source: r.source, seriesId: d.seriesId === undefined || d.seriesId === null ? null : num(d.seriesId),
    }
  })
  const once = withoutKavitaOverlap(all, (x, start, end) => {
    const whole = Math.max(1, (x.end ?? x.start).getTime() - x.start.getTime())
    const share = (end.getTime() - start.getTime()) / whole
    return { ...x, start, end, min: (end.getTime() - start.getTime()) / 60_000, pages: Math.round(x.pages * share) }
  })
  return once
    .filter(x => x.start >= from && x.start < to && (bookId === undefined || x.bookId === bookId))
    .sort((a, b) => a.start.getTime() - b.start.getTime())
}

/** Reading minutes per local day in [from, to] (Kavita, the paper-book timer and later the reader: every reading event), as the Reading page counts them. */
export async function readingMinutesByDay(db: Db, from: string, to: string): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  for (const s of await loadSessions(db, startOfLocalDay(from), startOfLocalDay(addDays(to, 1)))) {
    const d = localDate(s.start)
    out.set(d, (out.get(d) ?? 0) + s.min)
  }
  for (const [d, m] of out) out.set(d, round1(m))
  return out
}

/** The books read on each local day in [from, to], most minutes first, for a habit calendar's day. */
export async function readingBooksByDay(db: Db, from: string, to: string): Promise<Map<string, { title: string; minutes: number }[]>> {
  const days = new Map<string, Map<string, { title: string; minutes: number }>>()
  for (const s of await loadSessions(db, startOfLocalDay(from), startOfLocalDay(addDays(to, 1)))) {
    const d = localDate(s.start)
    const books = days.get(d) ?? new Map<string, { title: string; minutes: number }>()
    const b = books.get(s.bookKey) ?? { title: s.title, minutes: 0 }
    b.minutes += s.min
    books.set(s.bookKey, b)
    days.set(d, books)
  }
  return new Map([...days].map(([d, books]) => [d, [...books.values()].map(b => ({ ...b, minutes: round1(b.minutes) })).sort((x, y) => y.minutes - x.minutes)]))
}

/** Longest run of consecutive dates, and the run ending at `last` (or the day before, if `last` has none). */
function streaks(dates: Set<string>, first: string, last: string): { current: number; best: number } {
  let best = 0
  let run = 0
  for (const d of datesBetween(first, last)) {
    run = dates.has(d) ? run + 1 : 0
    best = Math.max(best, run)
  }
  let current = 0
  let d = dates.has(last) ? last : addDays(last, -1)
  while (dates.has(d) && d >= first) {
    current++
    d = addDays(d, -1)
  }
  return { current, best }
}

/**
 * Books finished in [from, to]: a book with a finish date (`finished_on`, e.g. from Notion) counts in the range
 * holding that date; one without counts when it's finished and its last session in the range was of it.
 */
function finishedIn(lastByBook: Map<string, S>, finishedOn: Map<number, string>, from: string, to: string): number {
  const bySession = [...lastByBook.values()].filter(s => s.finished && !(s.bookId !== null && finishedOn.has(s.bookId))).length
  const byDate = [...finishedOn.values()].filter(d => d >= from && d <= to).length
  return bySession + byDate
}

function figures(ss: S[], from: string, to: string, finishedOn: Map<number, string>) {
  const days = new Set(ss.map(s => localDate(s.start)))
  const lastByBook = new Map<string, S>()
  for (const s of ss) lastByBook.set(s.bookKey, s)
  const st = streaks(days, from, to)
  return {
    minutes: round1(ss.reduce((a, s) => a + s.min, 0)),
    sessions: ss.length,
    pages: ss.reduce((a, s) => a + s.pages, 0),
    finished: finishedIn(lastByBook, finishedOn, from, to),
    readingNow: lastByBook.size,
    streakDays: st.current,
    bestStreak: st.best,
  }
}

export async function buildReadingSummary(db: Db, from: string, to: string): Promise<ReadingSummary> {
  const prev = previousRange({ from, to })
  const w = rangeWindow({ from, to })
  const pw = rangeWindow(prev)
  const heatFrom = addDays(to, -364)
  const [cur, before, heat, kavitaAny, done] = await Promise.all([
    loadSessions(db, w.from, w.to), loadSessions(db, pw.from, pw.to),
    loadSessions(db, startOfLocalDay(heatFrom), w.to),
    queryRows<{ n: number }>(db, sql`select 1 as n from event where source in ('kavita', 'hearth') and kind = 'reading' limit 1`),
    queryRows<{ id: number; d: string }>(db, sql`select id, finished_on::text as d from book where finished_on is not null`),
  ])
  const finishedOn = new Map(done.map(r => [r.id, r.d]))
  const a = figures(cur, from, to, finishedOn)
  const b = figures(before, prev.from, prev.to, finishedOn)

  const byDay = new Map<string, S[]>()
  for (const s of cur) byDay.set(localDate(s.start), [...(byDay.get(localDate(s.start)) ?? []), s])
  const byDate: ReadingDay[] = datesBetween(from, to).map((date) => {
    const list = byDay.get(date) ?? []
    const books = new Map<string, { title: string; minutes: number; pages: number }>()
    for (const s of list) {
      const x = books.get(s.bookKey) ?? { title: s.title, minutes: 0, pages: 0 }
      x.minutes += s.min
      x.pages += s.pages
      books.set(s.bookKey, x)
    }
    return {
      date,
      kavitaMin: round1(list.filter(s => s.medium === 'kavita').reduce((x, s) => x + s.min, 0)),
      physicalMin: round1(list.filter(s => s.medium === 'physical').reduce((x, s) => x + s.min, 0)),
      pages: list.reduce((x, s) => x + s.pages, 0),
      sessions: list.length,
      kavitaPages: list.filter(s => s.medium === 'kavita').reduce((x, s) => x + s.pages, 0),
      physicalPages: list.filter(s => s.medium === 'physical').reduce((x, s) => x + s.pages, 0),
      kavitaSessions: list.filter(s => s.medium === 'kavita').length,
      physicalSessions: list.filter(s => s.medium === 'physical').length,
      books: [...books.values()].map(x => ({ ...x, minutes: round1(x.minutes) })).sort((p, q) => q.minutes - p.minutes),
    }
  })

  const heatMin = new Map<string, number>()
  for (const s of heat) heatMin.set(localDate(s.start), (heatMin.get(localDate(s.start)) ?? 0) + s.min)

  const booksRead = new Map<string, S>()
  for (const s of cur) booksRead.set(s.bookKey, s)
  const genreCount = new Map<string, number>()
  for (const s of booksRead.values()) for (const g of s.genres) genreCount.set(g, (genreCount.get(g) ?? 0) + 1)
  const authorMin = new Map<string, number>()
  for (const s of cur) for (const name of s.authors) authorMin.set(name, (authorMin.get(name) ?? 0) + s.min)

  const c = <T>(value: T, previous: T) => ({ value, previous })
  return {
    tiles: {
      minutes: c(a.minutes, b.minutes), sessions: c(a.sessions, b.sessions), pages: c(a.pages, b.pages), finished: c(a.finished, b.finished),
      readingNow: c(a.readingNow, b.readingNow), streakDays: c(a.streakDays, b.streakDays), bestStreak: c(a.bestStreak, b.bestStreak),
    },
    byDate,
    yearHeat: datesBetween(heatFrom, to).map(date => ({ date, minutes: round1(heatMin.get(date) ?? 0) })),
    genres: [...genreCount.entries()].map(([name, n]) => ({ name, books: n })).sort((x, y) => y.books - x.books || x.name.localeCompare(y.name)),
    authors: [...authorMin.entries()].map(([name, m]) => ({ name, minutes: round1(m) })).sort((x, y) => y.minutes - x.minutes).slice(0, 8),
    split: {
      books: { kavita: [...booksRead.values()].filter(s => s.medium === 'kavita').length, physical: [...booksRead.values()].filter(s => s.medium === 'physical').length },
      minutes: { kavita: round1(cur.filter(s => s.medium === 'kavita').reduce((x, s) => x + s.min, 0)), physical: round1(cur.filter(s => s.medium === 'physical').reduce((x, s) => x + s.min, 0)) },
    },
    kavitaHasSessions: kavitaAny.length > 0,
  }
}

/** One book with every session of it, its highlights and the figures for the book page. */
export async function buildBookDetail(db: Db, id: number): Promise<BookDetail | null> {
  const book = await getBook(db, id)
  if (!book) return null
  const [sessions, highlights] = await Promise.all([loadSessions(db, new Date(0), new Date(Date.now() + 86_400_000), id), listHighlights(db, id)])
  const minutes = sessions.reduce((a, s) => a + s.min, 0)
  const pages = sessions.reduce((a, s) => a + s.pages, 0)
  return {
    book,
    sessions: [...sessions].reverse().map(s => ({ at: s.start.toISOString(), end: s.end?.toISOString() ?? null, minutes: round1(s.min), pages: s.pages, medium: s.medium })),
    stats: {
      minutes: round1(minutes), sessions: sessions.length, pages,
      // A pace from a few minutes of reading means little, so it waits for a quarter of an hour.
      pagesPerHour: minutes >= 15 && pages > 0 ? round1(pages / (minutes / 60)) : null,
      startedAt: sessions[0]?.start.toISOString() ?? null,
      lastReadAt: sessions.at(-1)?.end?.toISOString() ?? sessions.at(-1)?.start.toISOString() ?? null,
      highlights: highlights.length,
    },
    highlights,
    journalConnected: Boolean(await getSourceConfig(db, 'chirp')),
  }
}
