import type { Db } from '../db/client'
import { setting } from '../db/schema'
import { upsertEvents } from '../events/store'
import { getSetting, setSetting } from '../settings/store'
import { getBook, updateBook } from './store'
import { resumeStartsNewSession } from '../../shared/readingTimer'

/** `pausedAt` is set while the clock is stopped (paused, or stopped and waiting for the page reached). */
export type Timer = { bookId: number; startedAt: string; startPage: number; pausedAt?: string | null }
export type TimerView = Timer & { pausedAt: string | null; title: string }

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
  return { ...t, pausedAt: t.pausedAt ?? null, title: b?.title ?? 'Removed book' }
}

/** Starts the one reading timer; `startPage` defaults to where the book was left. */
export async function startTimer(db: Db, p: { bookId: number; startPage?: number }, now: Date): Promise<TimerView> {
  const running = await getTimer(db)
  if (running) throw new ReadingError(409, `A reading timer is already running for ${running.title}`)
  const b = await getBook(db, p.bookId)
  if (!b) throw new ReadingError(404, 'No such book')
  const t: Timer = { bookId: b.id, startedAt: now.toISOString(), startPage: p.startPage ?? b.progressPage ?? 0, pausedAt: null }
  // Claim the one timer slot in a single statement, so two starts at the same moment can't both win.
  const claimed = await db.insert(setting).values({ key: KEY, value: t }).onConflictDoNothing({ target: setting.key }).returning({ key: setting.key })
  if (!claimed.length) {
    const other = await getTimer(db)
    throw new ReadingError(409, `A reading timer is already running for ${other?.title ?? 'another book'}`)
  }
  return { ...t, pausedAt: null, title: b.title }
}

/** One finished session as a physical `book/reading` event from the timer's start to `end`; the book moves to `endPage`. */
async function saveSession(db: Db, t: Timer, endPage: number, end: Date): Promise<{ minutes: number; pagesRead: number }> {
  if (endPage < t.startPage) throw new ReadingError(400, `The end page can't be before the start page (${t.startPage})`)
  const b = await getBook(db, t.bookId)
  const startAt = new Date(t.startedAt)
  const pagesRead = endPage - t.startPage
  await upsertEvents(db, [{
    source: 'book', kind: 'reading', startAt, endAt: end, externalId: `timer:${t.startedAt}`,
    data: { bookId: t.bookId, title: b?.title ?? 'Removed book', startPage: t.startPage, endPage, pagesRead, medium: 'physical' },
  }])
  if (b) await updateBook(db, b.id, { progressPage: endPage, status: 'reading' }, { markEdited: false })
  return { minutes: Math.round((end.getTime() - startAt.getTime()) / 60_000), pagesRead }
}

/**
 * Stops the timer and saves the session up to `endPage`. A paused timer's session ends when it was paused, so
 * pressing Stop (which pauses first) and answering the page later doesn't count the wait as reading.
 */
export async function stopTimer(db: Db, p: { endPage: number }, now: Date): Promise<{ minutes: number; pagesRead: number }> {
  const t = await getSetting<Timer>(db, KEY)
  if (!t) throw new ReadingError(400, 'No reading timer is running')
  const done = await saveSession(db, t, p.endPage, t.pausedAt ? new Date(t.pausedAt) : now)
  await setSetting(db, KEY, null)
  return done
}

/** Stops the clock without ending the session. Pausing a paused timer keeps the first pause. */
export async function pauseTimer(db: Db, now: Date): Promise<TimerView> {
  const t = await getSetting<Timer>(db, KEY)
  if (!t) throw new ReadingError(400, 'No reading timer is running')
  if (!t.pausedAt) await setSetting(db, KEY, { ...t, pausedAt: now.toISOString() })
  return (await getTimer(db))!
}

/**
 * Starts the clock again. Within 10 minutes of pausing it's the same session, and the pause is left out of its
 * length (the start moves later by the pause). After longer, the paused session is saved, ending when it was
 * paused, at `endPage` (required then), and a new session starts now from that page.
 */
export async function resumeTimer(db: Db, p: { endPage?: number }, now: Date): Promise<TimerView> {
  const t = await getSetting<Timer>(db, KEY)
  if (!t) throw new ReadingError(400, 'No reading timer is running')
  if (!t.pausedAt) return (await getTimer(db))!
  if (!resumeStartsNewSession(t.pausedAt, now)) {
    const paused = now.getTime() - Date.parse(t.pausedAt)
    await setSetting(db, KEY, { ...t, startedAt: new Date(Date.parse(t.startedAt) + paused).toISOString(), pausedAt: null })
    return (await getTimer(db))!
  }
  if (p.endPage === undefined) throw new ReadingError(400, 'Paused for more than 10 minutes: say which page you reached, and a new session starts')
  await saveSession(db, t, p.endPage, new Date(t.pausedAt))
  await setSetting(db, KEY, { bookId: t.bookId, startedAt: now.toISOString(), startPage: p.endPage, pausedAt: null })
  return (await getTimer(db))!
}
