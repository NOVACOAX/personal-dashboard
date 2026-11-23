import type { Db } from '../db/client'
import { setting } from '../db/schema'
import { upsertEvents } from '../events/store'
import { getSetting, setSetting } from '../settings/store'
import { coverPath, getBook, updateBook } from './store'
import { resumeStartsNewSession } from '../../shared/readingTimer'

/**
 * `pausedAt` is set while the clock is stopped: paused, or stopped and waiting for the page reached (`stopped`, set by
 * a Stop without a page, e.g. from the phone's widget).
 */
export type Timer = { bookId: number; startedAt: string; startPage: number; pausedAt?: string | null; stopped?: boolean }
export type TimerView = Omit<Timer, 'stopped'> & { pausedAt: string | null; title: string; needsPage: boolean; pages: number | null; cover: string | null }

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
  const { stopped, ...rest } = t
  return { ...rest, pausedAt: t.pausedAt ?? null, title: b?.title ?? 'Removed book', needsPage: !!stopped && !!t.pausedAt, pages: b?.pages ?? null, cover: coverPath(b?.coverRef ?? null) }
}

/**
 * The running timer for a phone's pause, resume or stop made for `bookId`. Another book's timer running now (the
 * phone's own start was refused, say) answers 409, so the phone's queued actions can never end someone else's
 * session; no timer at all is the usual 400. The web sends no book and acts on whatever runs.
 */
export async function timerFor(db: Db, bookId: number | undefined): Promise<TimerView | null> {
  const t = await getTimer(db)
  if (t && bookId !== undefined && t.bookId !== bookId) throw new ReadingError(409, `The timer running now is for ${t.title}`)
  return t
}

/**
 * When a phone action happened: its own time, never more than 5 minutes ahead of the server (then it's now), and
 * never before the running timer's start.
 */
export function actionTime(at: string | undefined, now: Date, startedAt?: string): Date {
  if (!at) return now
  let t = new Date(at)
  if (Number.isNaN(t.getTime()) || t.getTime() > now.getTime() + 5 * 60_000) t = now
  if (startedAt && t.getTime() < Date.parse(startedAt)) t = new Date(startedAt)
  return t
}

/** Starts the one reading timer; `startPage` defaults to where the book was left. */
export async function startTimer(db: Db, p: { bookId: number; startPage?: number }, now: Date, opts: { queued?: boolean } = {}): Promise<TimerView> {
  // A start the phone queued finds out later that one was running (spec §7.2a): it says so in the past tense.
  const clash = (title: string) => (opts.queued ? `A timer was already running for ${title}` : `A reading timer is already running for ${title}`)
  const running = await getTimer(db)
  if (running) throw new ReadingError(409, clash(running.title))
  const b = await getBook(db, p.bookId)
  if (!b) throw new ReadingError(404, 'No such book')
  const t: Timer = { bookId: b.id, startedAt: now.toISOString(), startPage: p.startPage ?? b.progressPage ?? 0, pausedAt: null }
  // Claim the one timer slot in a single statement, so two starts at the same moment can't both win.
  const claimed = await db.insert(setting).values({ key: KEY, value: t }).onConflictDoNothing({ target: setting.key }).returning({ key: setting.key })
  if (!claimed.length) {
    const other = await getTimer(db)
    throw new ReadingError(409, clash(other?.title ?? 'another book'))
  }
  return { ...t, pausedAt: null, title: b.title, needsPage: false, pages: b.pages ?? null, cover: b.cover ?? null }
}

/** One finished session as a physical `book/reading` event from the timer's start to `end`; the book moves to `endPage`. */
async function saveSession(db: Db, t: Timer, endPage: number, end: Date): Promise<{ minutes: number; pagesRead: number }> {
  if (endPage < t.startPage) throw new ReadingError(400, `The end page can't be before the start page (${t.startPage})`)
  const b = await getBook(db, t.bookId)
  if (b?.pages && endPage > b.pages) throw new ReadingError(400, `${b.title} has ${b.pages} pages`)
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

/**
 * Stop without the page (the phone's widget can't ask for a number): the clock stops at `now` and the timer waits
 * for the page reached (`needsPage`), which the app or the web asks next time. The wait isn't reading.
 */
export async function stopWithoutPage(db: Db, now: Date): Promise<{ needsPage: true; timer: TimerView }> {
  const t = await getSetting<Timer>(db, KEY)
  if (!t) throw new ReadingError(400, 'No reading timer is running')
  await setSetting(db, KEY, { ...t, pausedAt: t.pausedAt ?? now.toISOString(), stopped: true })
  return { needsPage: true, timer: (await getTimer(db))! }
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
    await setSetting(db, KEY, { ...t, startedAt: new Date(Date.parse(t.startedAt) + paused).toISOString(), pausedAt: null, stopped: false })
    return (await getTimer(db))!
  }
  if (p.endPage === undefined) throw new ReadingError(400, 'Paused for more than 10 minutes: say which page you reached, and a new session starts')
  await saveSession(db, t, p.endPage, new Date(t.pausedAt))
  await setSetting(db, KEY, { bookId: t.bookId, startedAt: now.toISOString(), startPage: p.endPage, pausedAt: null })
  return (await getTimer(db))!
}
