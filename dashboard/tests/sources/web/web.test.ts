import { createTestDb } from '../../helpers/db'
import { listEvents } from '../../../server/events/store'
import { ingestWeb } from '../../../server/sources/web/ingest'

const T = Date.parse('2026-11-18T09:00:00Z')
const body = { browser: 'Chrome', visits: [{ domain: 'youtube.com', start: T, end: T + 600_000 }, { domain: 'github.com', start: T + 600_000, end: T + 660_000 }] }
const day = { from: new Date('2026-11-18Z'), to: new Date('2026-11-19Z') }

test('web visits are stored once per device/domain/start', async () => {
  const db = await createTestDb()
  expect(await ingestWeb(db, 'chrome-mac', body)).toEqual({ ok: true, stored: 2 })
  expect(await ingestWeb(db, 'chrome-mac', body)).toEqual({ ok: true, stored: 2 })
  const ev = await listEvents(db, day)
  expect(ev).toHaveLength(2)
  expect(ev[0]).toMatchObject({ source: 'web', kind: 'visit', device: 'chrome-mac', externalId: `chrome-mac:youtube.com:${T}`,
    startAt: new Date(T), endAt: new Date(T + 600_000), data: { domain: 'youtube.com', browser: 'Chrome', durationSec: 600 } })
})

test('bad visits are rejected: full URLs, reversed times, over a day', async () => {
  const db = await createTestDb()
  await expect(ingestWeb(db, 'x', { browser: 'Chrome', visits: [{ domain: 'https://youtube.com/watch?v=1', start: T, end: T + 1000 }] })).rejects.toThrow()
  await expect(ingestWeb(db, 'x', { browser: 'Chrome', visits: [{ domain: 'a.com', start: T, end: T - 1 }] })).rejects.toThrow()
  await expect(ingestWeb(db, 'x', { browser: 'Chrome', visits: [{ domain: 'a.com', start: T, end: T + 90_000_000 }] })).rejects.toThrow()
})
