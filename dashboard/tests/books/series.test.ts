import { createTestDb } from '../helpers/db'
import { createPhysicalBook, getBook, updateBook, upsertKavitaBook, upsertKavitaVolumes } from '../../server/books/store'
import { getSeries, listSeries } from '../../server/books/series'
import { upsertEvents } from '../../server/events/store'

const goose = { seriesId: 1, libraryId: 1, title: 'Goosebumps', authors: ['R. L. Stine'], year: null, pages: 74, genres: [], description: 'Scary stories', pagesRead: 0 }
const vols = [
  { volumeId: 43, number: 3, title: 'Monster Blood', pages: 31, pagesRead: 0, chapterIds: [43] },
  { volumeId: 20, number: 1, title: 'Welcome to Dead House', pages: 20, pagesRead: 20, chapterIds: [20] },
  { volumeId: 18, number: 2, title: 'Stay Out of the Basement', pages: 23, pagesRead: 6, chapterIds: [18] },
]

test('listSeries gives one entry per split series with its counts', async () => {
  const db = await createTestDb()
  await upsertKavitaBook(db, { ...goose, seriesId: 2, title: 'A Lie In Church' })
  await createPhysicalBook(db, { title: 'Dune' })
  const { seriesId } = await upsertKavitaVolumes(db, goose, vols)
  await upsertEvents(db, [{ source: 'kavita', kind: 'reading', startAt: new Date('2026-11-20T17:00:00Z'), endAt: new Date('2026-11-20T17:25:00Z'), externalId: 'session:1', data: { seriesId: 1, chapterIds: [18], pagesRead: 6, durationSec: 1500 } }])
  const list = await listSeries(db)
  expect(list).toEqual([{
    id: seriesId, title: 'Goosebumps', authors: ['R. L. Stine'], cover: '/api/images/kavita-series/1',
    books: 3, finished: 1, pages: 74, pagesRead: 26, lastReadAt: '2026-11-20T17:25:00.000Z',
  }])
})

test('getSeries sorts its books by number', async () => {
  const db = await createTestDb()
  const { seriesId, bookIds } = await upsertKavitaVolumes(db, goose, vols)
  await updateBook(db, bookIds[2]!, { status: 'finished' })
  const s = (await getSeries(db, seriesId))!
  expect(s.items.map(b => b.seriesIndex)).toEqual([1, 2, 3])
  expect(s).toMatchObject({ description: 'Scary stories', finished: 2, pagesRead: 20 + 6 + 31 })
})

test('an unknown series is null', async () => {
  expect(await getSeries(await createTestDb(), 99)).toBeNull()
})

test('getBook carries seriesTitle', async () => {
  const db = await createTestDb()
  const { bookIds } = await upsertKavitaVolumes(db, goose, vols)
  expect((await getBook(db, bookIds[0]!))!).toMatchObject({ seriesTitle: 'Goosebumps', seriesIndex: 1 })
})
