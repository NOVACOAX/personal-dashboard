import { createTestDb } from '../helpers/db'
import { upsertEvents } from '../../server/events/store'
import { upsertKavitaVolumes } from '../../server/books/store'
import { ensureBuiltins, listHabits } from '../../server/habits/store'
import { dayValues } from '../../server/habits/values'
import { buildBookDetail, buildReadingSummary, readingMinutesByDay } from '../../server/insights/reading'
import { buildDay } from '../../server/insights/day'
import { buildRange } from '../../server/insights/range'
import { ingestReading } from '../../server/sources/hearth/reading'

// Review Focus 1: 30 minutes online (Kavita has the session, Hearth logged it too), then 20 more offline (Hearth only).
// Every count shows 50, not 30 and not 80. Tests run in Africa/Nairobi: 10:00 local is 07:00Z.
const at = (hm: string) => new Date(`2026-11-26T${hm}:00+03:00`)
const D = '2026-11-26'
const goose = { seriesId: 1, libraryId: 1, title: 'Goosebumps', authors: [], year: null, pages: 43, genres: [], description: null, pagesRead: 0 }

async function setUp() {
  const db = await createTestDb()
  await ensureBuiltins(db)
  const { bookIds } = await upsertKavitaVolumes(db, goose, [
    { volumeId: 20, number: 1, title: 'Welcome to Dead House', pages: 20, pagesRead: 0, chapterIds: [20] },
    { volumeId: 21, number: 2, title: 'Stay Out of the Basement', pages: 23, pagesRead: 0, chapterIds: [21] },
  ])
  await upsertEvents(db, [{
    source: 'kavita', kind: 'reading', startAt: at('10:00'), endAt: at('10:30'), externalId: 'session:7:1',
    data: { seriesId: 1, seriesName: 'Goosebumps', chapterIds: [21], pagesRead: 6, durationSec: 1800, medium: 'digital' },
  }])
  await ingestReading(db, {
    clientId: '0b9c7a52-6a51-4d0e-9a54-1f6f0b8a7c11', seriesId: 1, volumeId: 21, chapterId: 21, title: 'Stay Out of the Basement', format: 'epub',
    startAt: at('10:00').toISOString(), endAt: at('10:50').toISOString(), startPage: 0, endPage: 10, pagesRead: 10, utcOffsetMin: 180,
  }, at('12:00'))
  return { db, bookIds }
}

test('the Reading page, the habit and the minutes by day count 50', async () => {
  const { db } = await setUp()
  expect((await readingMinutesByDay(db, D, D)).get(D)).toBe(50)
  const s = await buildReadingSummary(db, D, D)
  expect(s.tiles.minutes.value).toBe(50)
  expect(s.byDate[0]!.kavitaMin).toBe(50)
  expect(s.byDate[0]!.books).toEqual([{ title: 'Stay Out of the Basement', minutes: 50, pages: 10 }])
  const reading = (await listHabits(db)).find(h => h.key === 'reading')!
  expect((await dayValues(db, reading, D, D)).get(D)!.value).toBe(50)
})

test('the timeline day and week have 50 minutes in the reading lane', async () => {
  const { db } = await setUp()
  const day = await buildDay(db, D, at('20:00'))
  expect(day.lanes.find(l => l.key === 'reading')!.minutes).toBe(50)
  const week = await buildRange(db, '2026-11-23', '2026-11-29', at('20:00'))
  expect(week.days.find(d => d.date === D)!.minutes.reading).toBe(50)
})

test('the Hearth session goes to the volume book it read', async () => {
  const { db, bookIds } = await setUp()
  const detail = (await buildBookDetail(db, bookIds[1]!))!
  expect(detail.stats.minutes).toBe(50)
  expect((await buildBookDetail(db, bookIds[0]!))!.stats.sessions).toBe(0)
})

test('Hearth reading of another series is counted in full beside Kavita', async () => {
  const { db } = await setUp()
  await ingestReading(db, {
    clientId: '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f', seriesId: 2, volumeId: 63, chapterId: 64, title: 'A Lie in Church', format: 'pdf',
    startAt: at('10:00').toISOString(), endAt: at('10:30').toISOString(), startPage: 1, endPage: 4, pagesRead: 3, utcOffsetMin: 180,
  }, at('12:00'))
  expect((await readingMinutesByDay(db, D, D)).get(D)).toBe(80)
})
