import { createTestDb } from '../helpers/db'
import { type NewEvent, listEvents, upsertEvents } from '../../server/events/store'
import { createPhysicalBook, getBook, upsertKavitaBook, upsertKavitaVolumes } from '../../server/books/store'
import { ReadingError, getTimer, startTimer, stopTimer } from '../../server/books/timer'
import { buildBookDetail, buildReadingSummary } from '../../server/insights/reading'

test('only one timer runs at a time', async () => {
  const db = await createTestDb()
  const a = await createPhysicalBook(db, { title: 'Piranesi', pages: 250 })
  const b = await createPhysicalBook(db, { title: 'Dune', pages: 600 })
  await startTimer(db, { bookId: a.id, startPage: 10 }, new Date('2026-11-19T17:00:00Z'))
  await expect(startTimer(db, { bookId: b.id }, new Date('2026-11-19T17:05:00Z'))).rejects.toMatchObject({ status: 409, message: 'A reading timer is already running for Piranesi' })
  expect(await getTimer(db)).toMatchObject({ bookId: a.id, title: 'Piranesi', startPage: 10, startedAt: '2026-11-19T17:00:00.000Z' })
  await expect(startTimer(db, { bookId: 999 }, new Date())).rejects.toBeInstanceOf(ReadingError)
})

test('end page before start page is rejected', async () => {
  const db = await createTestDb()
  const a = await createPhysicalBook(db, { title: 'Piranesi', pages: 250 })
  await startTimer(db, { bookId: a.id, startPage: 40 }, new Date('2026-11-19T17:00:00Z'))
  await expect(stopTimer(db, { endPage: 39 }, new Date('2026-11-19T17:30:00Z'))).rejects.toMatchObject({ status: 400 })
  expect(await getTimer(db)).not.toBeNull()
  // With no timer running, stopping is a 400 too.
  await expect(stopTimer(await createTestDb(), { endPage: 5 }, new Date())).rejects.toMatchObject({ status: 400 })
})

test('stopping the timer writes a physical reading event and moves progress', async () => {
  const db = await createTestDb()
  const a = await createPhysicalBook(db, { title: 'Piranesi', pages: 250 })
  await startTimer(db, { bookId: a.id, startPage: 40 }, new Date('2026-11-19T17:00:00Z'))
  await stopTimer(db, { endPage: 62 }, new Date('2026-11-19T17:45:00Z'))
  const [e] = await listEvents(db, { from: new Date('2026-11-19Z'), to: new Date('2026-11-20Z'), sources: ['book'] })
  expect(e).toMatchObject({
    source: 'book', kind: 'reading', startAt: new Date('2026-11-19T17:00:00Z'), endAt: new Date('2026-11-19T17:45:00Z'), externalId: 'timer:2026-11-19T17:00:00.000Z',
    data: { bookId: a.id, title: 'Piranesi', startPage: 40, endPage: 62, pagesRead: 22, medium: 'physical' },
  })
  expect(await getBook(db, a.id)).toMatchObject({ progressPage: 62, status: 'reading' })
  expect(await getTimer(db)).toBeNull()
})

test('reading by date sums Kavita and physical sessions per day with their books', async () => {
  const db = await createTestDb()
  await upsertKavitaBook(db, { seriesId: 2, libraryId: 1, title: 'Dune', authors: ['Frank Herbert'], year: 1965, pages: 600, genres: ['Sci-Fi'], description: null, pagesRead: 40 })
  const p = await createPhysicalBook(db, { title: 'Piranesi', authors: ['Susanna Clarke'], pages: 250, genres: ['Fantasy'] })
  const kavita = (at: string, min: number, pages: number): NewEvent => ({
    source: 'kavita', kind: 'reading', startAt: new Date(at), endAt: new Date(new Date(at).getTime() + min * 60_000), externalId: `session:${at}`,
    data: { seriesId: 2, seriesName: 'Dune', pagesRead: pages, durationSec: min * 60, medium: 'digital' },
  })
  await upsertEvents(db, [
    kavita('2026-11-10T17:00:00Z', 30, 20), kavita('2026-11-10T19:00:00Z', 15, 8), kavita('2026-11-12T17:00:00Z', 10, 5),
    { source: 'book', kind: 'reading', startAt: new Date('2026-11-10T05:00:00Z'), endAt: new Date('2026-11-10T05:40:00Z'), externalId: 'timer:x',
      data: { bookId: p.id, title: 'Piranesi', startPage: 0, endPage: 22, pagesRead: 22, medium: 'physical' } },
  ])
  const s = await buildReadingSummary(db, '2026-11-01', '2026-11-30')
  const d = s.byDate.find(x => x.date === '2026-11-10')!
  expect(d).toMatchObject({ kavitaMin: 45, physicalMin: 40, pages: 50, sessions: 3, kavitaPages: 28, physicalPages: 22, kavitaSessions: 2, physicalSessions: 1 })
  expect(d.books).toEqual([{ title: 'Dune', minutes: 45, pages: 28 }, { title: 'Piranesi', minutes: 40, pages: 22 }])
  expect(s.byDate).toHaveLength(30)
  expect(s.tiles.minutes.value).toBe(95)
  expect(s.tiles.sessions.value).toBe(4)
  expect(s.tiles.bestStreak.value).toBe(1)
  expect(s.yearHeat).toHaveLength(365)
  expect(s.split.minutes).toEqual({ kavita: 55, physical: 40 })
  expect(s.split.books).toEqual({ kavita: 1, physical: 1 })
  expect(s.authors[0]).toEqual({ name: 'Frank Herbert', minutes: 55 })
  expect(s.genres).toEqual([{ name: 'Fantasy', books: 1 }, { name: 'Sci-Fi', books: 1 }])
})

test('two timers started at the same moment: only one runs', async () => {
  const db = await createTestDb()
  const a = await createPhysicalBook(db, { title: 'Piranesi', pages: 250 })
  const b = await createPhysicalBook(db, { title: 'Dune', pages: 600 })
  const now = new Date('2026-11-19T17:00:00Z')
  const results = await Promise.allSettled([startTimer(db, { bookId: a.id }, now), startTimer(db, { bookId: b.id }, now)])
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
  expect(results.filter(r => r.status === 'rejected').map(r => (r as PromiseRejectedResult).reason.status)).toEqual([409])
})

describe('sessions of a split series', () => {
  const goose = { seriesId: 1, libraryId: 1, title: 'Goosebumps', authors: ['R. L. Stine'], year: null, pages: 74, genres: [], description: null, pagesRead: 0 }
  const vols = [
    { volumeId: 20, number: 1, title: 'Welcome to Dead House', pages: 20, pagesRead: 0, chapterIds: [20] },
    { volumeId: 18, number: 2, title: 'Stay Out of the Basement', pages: 23, pagesRead: 6, chapterIds: [18] },
  ]
  const session = (id: string, data: Record<string, unknown>): NewEvent => ({
    source: 'kavita', kind: 'reading', startAt: new Date('2026-11-20T17:00:00Z'), endAt: new Date('2026-11-20T17:25:00Z'), externalId: `session:${id}`,
    data: { seriesId: 1, seriesName: 'Goosebumps', pagesRead: 6, durationSec: 1500, medium: 'digital', ...data },
  })

  test('a session maps to its volume', async () => {
    const db = await createTestDb()
    const { bookIds } = await upsertKavitaVolumes(db, goose, vols)
    await upsertEvents(db, [session('1', { chapterIds: [18] })])
    expect((await buildBookDetail(db, bookIds[1]!))!.stats).toMatchObject({ sessions: 1, pages: 6 })
    expect((await buildBookDetail(db, bookIds[0]!))!.stats.sessions).toBe(0)
    const s = await buildReadingSummary(db, '2026-11-20', '2026-11-20')
    expect(s.byDate[0]!.books).toEqual([{ title: 'Stay Out of the Basement', minutes: 25, pages: 6 }])
    expect((await getBook(db, bookIds[1]!))!.lastReadAt).toBe('2026-11-20T17:25:00.000Z')
  })

  test('a session without volume ids goes to the first volume', async () => {
    const db = await createTestDb()
    const { bookIds } = await upsertKavitaVolumes(db, goose, vols)
    await upsertEvents(db, [session('2', {})])
    expect((await buildBookDetail(db, bookIds[0]!))!.stats.sessions).toBe(1)
    expect((await buildBookDetail(db, bookIds[1]!))!.stats.sessions).toBe(0)
    const s = await buildReadingSummary(db, '2026-11-20', '2026-11-20')
    expect(s.tiles.sessions.value).toBe(1)
  })
})

test('review: a session reading chapters of two volumes counts once', async () => {
  const db = await createTestDb()
  const goose = { seriesId: 1, libraryId: 1, title: 'Goosebumps', authors: [], year: null, pages: 74, genres: [], description: null, pagesRead: 0 }
  await upsertKavitaVolumes(db, goose, [
    { volumeId: 20, number: 1, title: 'One', pages: 20, pagesRead: 0, chapterIds: [11] },
    { volumeId: 18, number: 2, title: 'Two', pages: 23, pagesRead: 0, chapterIds: [21] },
  ])
  await upsertEvents(db, [{
    source: 'kavita', kind: 'reading', startAt: new Date('2026-11-20T17:00:00Z'), endAt: new Date('2026-11-20T17:30:00Z'), externalId: 'session:two',
    data: { seriesId: 1, chapterIds: [11, 21], pagesRead: 10, durationSec: 1800, medium: 'digital' },
  }])
  const s = await buildReadingSummary(db, '2026-11-20', '2026-11-20')
  expect(s.tiles.sessions.value).toBe(1)
  expect(s.tiles.minutes.value).toBe(30)
})
