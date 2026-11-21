import { createTestDb } from '../../helpers/db'
import { listEvents } from '../../../server/events/store'
import { ingestWeb } from '../../../server/sources/web/ingest'

const T = Date.parse('2026-11-18T09:00:00Z')
const body = { browser: 'Chrome', visits: [{ domain: 'youtube.com', start: T, end: T + 600_000 }, { domain: 'github.com', start: T + 600_000, end: T + 660_000 }] }
const day = { from: new Date('2026-11-18Z'), to: new Date('2026-11-19Z') }

test('web visits are stored once per device/domain/start', async () => {
  const db = await createTestDb()
  expect(await ingestWeb(db, 'chrome-mac', body)).toEqual({ ok: true, stored: 2, skipped: 0, videos: 0 })
  expect(await ingestWeb(db, 'chrome-mac', body)).toEqual({ ok: true, stored: 2, skipped: 0, videos: 0 })
  const ev = await listEvents(db, day)
  expect(ev).toHaveLength(2)
  expect(ev[0]).toMatchObject({ source: 'web', kind: 'visit', device: 'chrome-mac', externalId: `chrome-mac:youtube.com:${T}`,
    startAt: new Date(T), endAt: new Date(T + 600_000), data: { domain: 'youtube.com', browser: 'Chrome', durationSec: 600 } })
})

test('bad visits are skipped, not stored: full URLs, reversed times, over a day', async () => {
  const db = await createTestDb()
  for (const visit of [{ domain: 'https://youtube.com/watch?v=1', start: T, end: T + 1000 }, { domain: 'a.com', start: T, end: T - 1 }, { domain: 'a.com', start: T, end: T + 90_000_000 }]) {
    expect(await ingestWeb(db, 'x', { browser: 'Chrome', visits: [visit] })).toEqual({ ok: true, stored: 0, skipped: 1, videos: 0 })
  }
  await expect(ingestWeb(db, 'x', { visits: 'nope' })).rejects.toThrow()
})

test('YouTube videos from the extension become youtube/watch events with the device name', async () => {
  const db = await createTestDb()
  const videos = [
    { videoId: 'dQw4w9WgXcQ', title: 'Never Gonna Give You Up', channel: 'Rick Astley', start: T, end: T + 300_000, playedSec: 212 },
    { videoId: 'abcdefghijk', title: 'Other', channel: null, start: T + 400_000, end: T + 500_000, playedSec: 90 },
  ]
  expect(await ingestWeb(db, 'chrome-mac', { ...body, videos })).toEqual({ ok: true, stored: 2, skipped: 0, videos: 2 })
  const yt = (await listEvents(db, { ...day, sources: ['youtube'] }))
  expect(yt).toHaveLength(2)
  expect(yt[0]).toMatchObject({
    source: 'youtube', kind: 'watch', device: 'chrome-mac', externalId: `chrome-mac:yt:dQw4w9WgXcQ:${T}`, startAt: new Date(T), endAt: new Date(T + 212_000),
    data: { videoId: 'dQw4w9WgXcQ', title: 'Never Gonna Give You Up', channel: 'Rick Astley', seconds: 212, device: 'mac', origin: 'extension', owner: 'mine' },
  })
  // The same video sent again with more seconds updates it.
  await ingestWeb(db, 'chrome-mac', { visits: [], videos: [{ ...videos[0], playedSec: 250 }] })
  expect((await listEvents(db, { ...day, sources: ['youtube'] }))[0]!.data).toMatchObject({ seconds: 250 })
})

test('a bad video id is skipped and the visits are still stored', async () => {
  const db = await createTestDb()
  const bad = [{ videoId: 'not-an-id', title: 'x', channel: null, start: T, end: T + 1000, playedSec: 10 }, { videoId: 'dQw4w9WgXcQ', title: 'x'.repeat(301), channel: null, start: T, end: T + 1000, playedSec: 10 }]
  expect(await ingestWeb(db, 'chrome-mac', { ...body, videos: bad })).toEqual({ ok: true, stored: 2, skipped: 0, videos: 0 })
})
