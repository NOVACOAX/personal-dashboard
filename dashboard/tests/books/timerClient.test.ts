import { beforeEach, expect, test, vi } from 'vitest'
import type { Db } from '../../server/db/client'
import { createPhysicalBook } from '../../server/books/store'
import { getTimer, startTimer } from '../../server/books/timer'
import { listEvents } from '../../server/events/store'
import { createTestDb } from '../helpers/db'
import { callRoute, type RouteError } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))

const R = '../../server/api/reading'
const at = (hm: string) => `2026-11-19T${hm}:00.000Z`
const route = (path: string, body: unknown) => callRoute<Record<string, unknown>>(`${R}/${path}`, { params: {}, body })
const start = (b: unknown) => route('timer.post.ts', b)
const pause = (b: unknown) => route('timer/pause.post.ts', b)
const resume = (b: unknown) => route('timer/resume.post.ts', b)
const stop = (b: unknown) => route('timer/stop.post.ts', b)
const sessions = async () => (await listEvents(db, { from: new Date('2026-11-18Z'), to: new Date('2026-11-21Z'), sources: ['book'] }))
  .map(e => ({ start: e.startAt.toISOString(), end: e.endAt!.toISOString(), from: e.data.startPage, to: e.data.endPage }))

let phone: number
let web: number
beforeEach(async () => {
  db = await createTestDb()
  phone = (await createPhysicalBook(db, { title: 'Phone Book', pages: 300 })).id
  web = (await createPhysicalBook(db, { title: 'Web Book', pages: 300 })).id
  vi.useFakeTimers({ now: new Date(at('11:00')), toFake: ['Date'] })
})

test('a start replayed at 11:00 still records 09:00', async () => {
  await start({ clientId: 's1', bookId: phone, startPage: 10, at: at('09:00') })
  await start({ clientId: 's1', bookId: phone, startPage: 10, at: at('09:00') })
  await stop({ clientId: 'e1', endPage: 30, at: at('09:40') })
  expect(await sessions()).toEqual([{ start: at('09:00'), end: at('09:40'), from: 10, to: 30 }])
})

test('stop without a page waits for the page and the wait is not reading', async () => {
  await start({ clientId: 's1', bookId: phone, startPage: 10, at: at('09:00') })
  const r = await stop({ clientId: 'e1', at: at('09:30') })
  expect(r).toMatchObject({ needsPage: true, timer: { pausedAt: at('09:30'), needsPage: true } })
  expect(await getTimer(db)).toMatchObject({ pausedAt: at('09:30'), needsPage: true })
  // The page comes an hour and a half later (from the web, which sends no time).
  await stop({ endPage: 25 })
  expect(await sessions()).toEqual([{ start: at('09:00'), end: at('09:30'), from: 10, to: 25 }])
  expect(await getTimer(db)).toBeNull()
})

test('a replayed stop is a no-op, not an error', async () => {
  await start({ clientId: 's1', bookId: phone, startPage: 10, at: at('09:00') })
  const first = await stop({ clientId: 'e1', endPage: 30, at: at('09:40') })
  expect(await stop({ clientId: 'e1', endPage: 30, at: at('09:40') })).toEqual(first)
  expect(await sessions()).toHaveLength(1)
})

test('replayed pause and resume answer like the first time and change nothing', async () => {
  await start({ clientId: 's1', bookId: phone, startPage: 10, at: at('09:00') })
  await pause({ clientId: 'p1', at: at('09:20') })
  await resume({ clientId: 'r1', at: at('09:25') })
  const t = await getTimer(db)
  await pause({ clientId: 'p1', at: at('09:20') })
  await resume({ clientId: 'r1', at: at('09:25') })
  expect(await getTimer(db)).toEqual(t)
  expect(t).toMatchObject({ startedAt: at('09:05'), pausedAt: null, needsPage: false })
})

test('a queued start clashing with a running timer is refused with the running book', async () => {
  await startTimer(db, { bookId: web }, new Date(at('09:00')))
  await expect(start({ clientId: 'p1', bookId: phone, at: at('09:05') })).rejects.toMatchObject({ statusCode: 409, statusMessage: 'A timer was already running for Web Book' })
  expect(await getTimer(db)).toMatchObject({ bookId: web })
})

test('a time in the future is taken as now, and one before the start as the start', async () => {
  await start({ clientId: 's1', bookId: phone, startPage: 10, at: at('12:00') })
  expect(await getTimer(db)).toMatchObject({ startedAt: at('11:00') })
  await pause({ clientId: 'p1', at: at('08:00') })
  expect(await getTimer(db)).toMatchObject({ pausedAt: at('11:00') })
})

test('the web timer still works without a client time', async () => {
  await start({ bookId: phone, startPage: 10 })
  expect(await getTimer(db)).toMatchObject({ startedAt: at('11:00'), needsPage: false })
  const err = await start({ bookId: web }).catch((e: RouteError) => e)
  expect(err).toMatchObject({ statusCode: 409 })
})

test('a queued stop for another book than the running timer is refused and changes nothing', async () => {
  await startTimer(db, { bookId: web }, new Date(at('09:00')))
  await expect(start({ clientId: 'p1', bookId: phone, at: at('09:05') })).rejects.toMatchObject({ statusCode: 409 })
  await expect(stop({ clientId: 'p2', bookId: phone, endPage: 230, at: at('09:40') })).rejects.toMatchObject({ statusCode: 409 })
  await expect(pause({ clientId: 'p3', bookId: phone, at: at('09:41') })).rejects.toMatchObject({ statusCode: 409 })
  await expect(resume({ clientId: 'p4', bookId: phone, at: at('09:42') })).rejects.toMatchObject({ statusCode: 409 })
  expect(await getTimer(db)).toMatchObject({ bookId: web, pausedAt: null, needsPage: false })
  expect(await sessions()).toEqual([])
})

test('the page reached can not be past the book\'s last page, and the timer says how many pages the book has', async () => {
  await start({ clientId: 's1', bookId: phone, startPage: 10, at: at('09:00') })
  expect(await getTimer(db)).toMatchObject({ pages: 300 })
  await expect(stop({ clientId: 'e1', endPage: 301, at: at('09:40') })).rejects.toMatchObject({ statusCode: 400, statusMessage: 'Phone Book has 300 pages' })
  expect(await getTimer(db)).not.toBeNull()
})

test('the timer carries its book\'s cover', async () => {
  const { book } = await import('../../server/db/schema')
  const { eq } = await import('drizzle-orm')
  await db.update(book).set({ coverRef: 'openlibrary:123' }).where(eq(book.id, phone))
  await start({ clientId: 's1', bookId: phone, at: at('09:00') })
  expect(await getTimer(db)).toMatchObject({ cover: '/api/images/openlibrary/123' })
})
