import { createTestDb } from '../helpers/db'
import { listEvents } from '../../server/events/store'
import { createPhysicalBook, getBook } from '../../server/books/store'
import { getTimer, pauseTimer, resumeTimer, startTimer, stopTimer } from '../../server/books/timer'

const at = (hm: string) => new Date(`2026-11-19T${hm}:00Z`)
const sessions = async (db: Awaited<ReturnType<typeof createTestDb>>) =>
  (await listEvents(db, { from: new Date('2026-11-19Z'), to: new Date('2026-11-20Z'), sources: ['book'] }))
    .map(e => ({ start: e.startAt.toISOString().slice(11, 16), end: e.endAt!.toISOString().slice(11, 16), from: e.data.startPage, to: e.data.endPage }))

async function reading(startPage = 40) {
  const db = await createTestDb()
  const book = await createPhysicalBook(db, { title: 'Piranesi', pages: 250 })
  await startTimer(db, { bookId: book.id, startPage }, at('17:00'))
  return { db, book }
}

test('a new timer is not paused', async () => {
  const { db } = await reading()
  expect(await getTimer(db)).toMatchObject({ pausedAt: null })
})

test('pausing freezes the clock; stopping while paused ends the session when it was paused', async () => {
  const { db } = await reading()
  await pauseTimer(db, at('17:20'))
  expect(await getTimer(db)).toMatchObject({ pausedAt: '2026-11-19T17:20:00.000Z' })
  // Asked for the page much later: the session still ends at 17:20.
  expect(await stopTimer(db, { endPage: 55 }, at('17:50'))).toEqual({ minutes: 20, pagesRead: 15 })
  expect(await sessions(db)).toEqual([{ start: '17:00', end: '17:20', from: 40, to: 55 }])
  expect(await getTimer(db)).toBeNull()
})

test('pausing twice keeps the first pause', async () => {
  const { db } = await reading()
  await pauseTimer(db, at('17:20'))
  await pauseTimer(db, at('17:25'))
  expect(await getTimer(db)).toMatchObject({ pausedAt: '2026-11-19T17:20:00.000Z' })
})

test('resuming within 10 minutes keeps one session and leaves the pause out of its length', async () => {
  const { db } = await reading()
  await pauseTimer(db, at('17:20'))
  await resumeTimer(db, {}, at('17:30')) // exactly 10 minutes: still the same session
  expect(await getTimer(db)).toMatchObject({ pausedAt: null, startPage: 40, startedAt: '2026-11-19T17:10:00.000Z' })
  expect(await stopTimer(db, { endPage: 70 }, at('17:40'))).toEqual({ minutes: 30, pagesRead: 30 })
  expect(await sessions(db)).toEqual([{ start: '17:10', end: '17:40', from: 40, to: 70 }])
})

test('resuming after more than 10 minutes needs the page reached, and starts a new session from it', async () => {
  const { db, book } = await reading()
  await pauseTimer(db, at('17:20'))
  await expect(resumeTimer(db, {}, at('17:31'))).rejects.toMatchObject({ status: 400 })
  expect(await getTimer(db)).toMatchObject({ pausedAt: '2026-11-19T17:20:00.000Z' }) // still paused
  await expect(resumeTimer(db, { endPage: 39 }, at('17:31'))).rejects.toMatchObject({ status: 400 })

  await resumeTimer(db, { endPage: 52 }, at('17:31'))
  expect(await sessions(db)).toEqual([{ start: '17:00', end: '17:20', from: 40, to: 52 }])
  expect(await getBook(db, book.id)).toMatchObject({ progressPage: 52 })
  expect(await getTimer(db)).toMatchObject({ startedAt: '2026-11-19T17:31:00.000Z', startPage: 52, pausedAt: null })

  await stopTimer(db, { endPage: 60 }, at('17:45'))
  expect(await sessions(db)).toEqual([
    { start: '17:00', end: '17:20', from: 40, to: 52 },
    { start: '17:31', end: '17:45', from: 52, to: 60 },
  ])
})

test('resuming a timer that is not paused changes nothing; pausing or resuming with no timer is refused', async () => {
  const { db } = await reading()
  await resumeTimer(db, {}, at('17:05'))
  expect(await getTimer(db)).toMatchObject({ startedAt: '2026-11-19T17:00:00.000Z', pausedAt: null })
  const empty = await createTestDb()
  await expect(pauseTimer(empty, at('17:00'))).rejects.toMatchObject({ status: 400 })
  await expect(resumeTimer(empty, {}, at('17:00'))).rejects.toMatchObject({ status: 400 })
})
