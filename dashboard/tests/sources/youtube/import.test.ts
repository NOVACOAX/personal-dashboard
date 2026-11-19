import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zipSync } from 'fflate'
import { createTestDb } from '../../helpers/db'
import { listEvents } from '../../../server/events/store'
import { importYoutube, parseTakeout } from '../../../server/sources/youtube/importTakeout'

const raw = readFileSync(join(__dirname, '../../fixtures/youtube/watch-history.json'))
const json = JSON.parse(raw.toString('utf8'))
const all = { from: new Date('2026-11-01Z'), to: new Date('2026-11-30Z'), sources: ['youtube'] }
const storeDir = mkdtempSync(join(tmpdir(), 'pd-yt-'))

test('parseTakeout keeps only YouTube Music entries and cleans titles', () => {
  const out = parseTakeout(json)
  expect(out).toHaveLength(3)
  expect(out[0]).toEqual({ videoId: 'bad11111111', title: 'Bad Energy', channel: 'Bien', at: new Date('2026-11-10T09:52:01.123Z') })
  expect(out[1]).toMatchObject({ videoId: 'extra222222', title: 'Extravaganza', channel: 'Sauti Sol' })
})

test('re-importing the same history adds nothing', async () => {
  const db = await createTestDb()
  const zip = zipSync({ 'Takeout/YouTube and YouTube Music/history/watch-history.json': new Uint8Array(raw) })
  expect(await importYoutube(db, [{ filename: 'takeout-001.zip', bytes: zip }], storeDir)).toMatchObject({ plays: 3, skipped: 2 })
  const events = await listEvents(db, all)
  expect(events).toHaveLength(3)
  expect(events[0]).toMatchObject({ source: 'youtube', kind: 'play', endAt: null, externalId: 'bad11111111:2026-11-09T20:15:30.000Z',
    data: { videoId: 'bad11111111', title: 'Bad Energy', channel: 'Bien' } })

  // The same file again, then a later export that overlaps it: no new plays.
  expect(await importYoutube(db, [{ filename: 'takeout-001.zip', bytes: zip }], storeDir)).toMatchObject({ plays: 0 })
  const later = [...json, { header: 'YouTube Music', title: 'Watched Snooze', titleUrl: 'https://music.youtube.com/watch?v=snooze44444', subtitles: [{ name: 'SZA' }], time: '2026-11-12T08:00:00Z' }]
  expect(await importYoutube(db, [{ filename: 'watch-history.json', bytes: new TextEncoder().encode(JSON.stringify(later)) }], storeDir)).toMatchObject({ plays: 1 })
  expect(await listEvents(db, all)).toHaveLength(4)
})
