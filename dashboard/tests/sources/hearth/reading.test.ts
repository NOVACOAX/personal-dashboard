import { createTestDb } from '../../helpers/db'
import { listEvents } from '../../../server/events/store'
import { ReadingIngestError, ingestReading } from '../../../server/sources/hearth/reading'

const now = new Date('2026-11-26T12:00:00Z')
const body = (o: Record<string, unknown> = {}) => ({
  clientId: '6f1c2a9e-3b7d-4c11-9a0e-2d5b8f7e1a01', seriesId: 1, volumeId: 20, chapterId: 20, title: 'Welcome to Dead House', format: 'epub',
  startAt: '2026-11-26T10:00:00Z', endAt: '2026-11-26T10:50:00Z', startPage: 1, endPage: 9, pagesRead: 8, wordsRead: 2400, utcOffsetMin: 180, ...o,
})
const all = (db: Awaited<ReturnType<typeof createTestDb>>) => listEvents(db, { from: new Date('2026-11-01Z'), to: new Date('2026-12-01Z') })

test('a session becomes one hearth reading event; the same clientId again is the same event', async () => {
  const db = await createTestDb()
  await ingestReading(db, body(), now)
  await ingestReading(db, body({ endPage: 10, pagesRead: 9 }), now)
  const events = await all(db)
  expect(events).toHaveLength(1)
  expect(events[0]).toMatchObject({
    source: 'hearth', kind: 'reading', externalId: 'hearth:6f1c2a9e-3b7d-4c11-9a0e-2d5b8f7e1a01',
    startAt: new Date('2026-11-26T10:00:00Z'), endAt: new Date('2026-11-26T10:50:00Z'), utcOffsetMin: 180,
    data: { seriesId: 1, chapterIds: [20], volumeId: 20, seriesName: 'Welcome to Dead House', format: 'epub', pagesRead: 9, wordsRead: 2400, durationSec: 3000, medium: 'digital', via: 'hearth', startPage: 1, endPage: 10 },
  })
})

test.each([
  ['the end before the start', { endAt: '2026-11-26T09:59:00Z' }],
  ['the end equal to the start', { endAt: '2026-11-26T10:00:00Z' }],
  ['a session over 12 hours', { startAt: '2026-11-25T21:00:00Z', endAt: '2026-11-26T09:01:00Z' }],
  ['a start in the future', { startAt: '2026-11-26T12:06:00Z', endAt: '2026-11-26T12:30:00Z' }],
  ['no clientId', { clientId: '' }],
  ['a format that is not epub or pdf', { format: 'cbz' }],
])('rejects %s with 400', async (_name, o) => {
  const db = await createTestDb()
  await expect(ingestReading(db, body(o), now)).rejects.toMatchObject({ status: 400 })
  await expect(ingestReading(db, body(o), now)).rejects.toBeInstanceOf(ReadingIngestError)
  expect(await all(db)).toHaveLength(0)
})

test('a start up to 5 minutes ahead (a fast phone clock) is accepted', async () => {
  const db = await createTestDb()
  await ingestReading(db, body({ startAt: '2026-11-26T12:04:00Z', endAt: '2026-11-26T12:20:00Z' }), now)
  expect(await all(db)).toHaveLength(1)
})
