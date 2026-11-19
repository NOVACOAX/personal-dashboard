import type { Db } from '../db/client'
import { setting } from '../db/schema'
import { upsertEvents } from '../events/store'
import { getSetting, setSetting } from '../settings/store'
import { getBook, updateBook } from './store'

export type Timer = { bookId: number; startedAt: string; startPage: number }
export type TimerView = Timer & { title: string }

/** A refused timer action; `status` is the HTTP status the route answers with. */
export class ReadingError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

const KEY = 'reading.timer'

export async function getTimer(db: Db): Promise<TimerView | null> {
  const t = await getSetting<Timer>(db, KEY)
  if (!t) return null
  const b = await getBook(db, t.bookId)
  return { ...t, title: b?.title ?? 'Removed book' }
}

/** Starts the one reading timer; `startPage` defaults to where the book was left. */
export async function startTimer(db: Db, p: { bookId: number; startPage?: number }, now: Date): Promise<TimerView> {
  const running = await getTimer(db)
  if (running) throw new ReadingError(409, `A reading timer is already running for ${running.title}`)
  const b = await getBook(db, p.bookId)
  if (!b) throw new ReadingError(404, 'No such book')
  const t: Timer = { bookId: b.id, startedAt: now.toISOString(), startPage: p.startPage ?? b.progressPage ?? 0 }
  // Claim the one timer slot in a single statement, so two starts at the same moment can't both win.
  const claimed = await db.insert(setting).values({ key: KEY, value: t }).onConflictDoNothing({ target: setting.key }).returning({ key: setting.key })
  if (!claimed.length) {
    const other = await getTimer(db)
    throw new ReadingError(409, `A reading timer is already running for ${other?.title ?? 'another book'}`)
  }
  return { ...t, title: b.title }
}

/** Stops the timer: a physical `book/reading` session from start to now, and the book moves to `endPage`. */
export async function stopTimer(db: Db, p: { endPage: number }, now: Date): Promise<{ minutes: number; pagesRead: number }> {
  const t = await getSetting<Timer>(db, KEY)
  if (!t) throw new ReadingError(400, 'No reading timer is running')
  if (p.endPage < t.startPage) throw new ReadingError(400, `The end page can't be before the start page (${t.startPage})`)
  const b = await getBook(db, t.bookId)
  const startAt = new Date(t.startedAt)
  const pagesRead = p.endPage - t.startPage
  await upsertEvents(db, [{
    source: 'book', kind: 'reading', startAt, endAt: now, externalId: `timer:${t.startedAt}`,
    data: { bookId: t.bookId, title: b?.title ?? 'Removed book', startPage: t.startPage, endPage: p.endPage, pagesRead, medium: 'physical' },
  }])
  if (b) await updateBook(db, b.id, { progressPage: p.endPage, status: 'reading' }, { markEdited: false })
  await setSetting(db, KEY, null)
  return { minutes: Math.round((now.getTime() - startAt.getTime()) / 60_000), pagesRead }
}
