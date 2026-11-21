import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zipSync } from 'fflate'
import { createTestDb } from '../../helpers/db'
import { listEvents } from '../../../server/events/store'
import { importYoutube, parseTakeout, rereadStoredTakeouts } from '../../../server/sources/youtube/importTakeout'
import { importFile, youtubeHistory } from '../../../server/db/schema'

const raw = readFileSync(join(__dirname, '../../fixtures/youtube/watch-history.json'))
const json = JSON.parse(raw.toString('utf8'))
const all = { from: new Date('2026-11-01Z'), to: new Date('2026-11-30Z'), sources: ['youtube'] }
const storeDir = mkdtempSync(join(tmpdir(), 'pd-yt-'))

test('parseTakeout keeps plain YouTube entries with their header', () => {
  const out = parseTakeout(json)
  // 3 Music, 1 plain; the removed video (no URL) is dropped.
  expect(out).toHaveLength(4)
  expect(out[0]).toEqual({ videoId: 'bad11111111', title: 'Bad Energy', channel: 'Bien', at: new Date('2026-11-10T09:52:01.123Z'), header: 'YouTube Music' })
  expect(out[3]).toEqual({ videoId: 'bike3333333', title: 'How to fix a bike chain', channel: 'Bike Channel', at: new Date('2026-11-08T12:00:00Z'), header: 'YouTube' })
})

test('importYoutube stores history rows and no events', async () => {
  const db = await createTestDb()
  const zip = zipSync({ 'Takeout/YouTube and YouTube Music/history/watch-history.json': new Uint8Array(raw) })
  expect(await importYoutube(db, [{ filename: 'takeout-001.zip', bytes: zip }], storeDir)).toEqual({ entries: 4, new: 4, files: 1 })
  expect(await listEvents(db, all)).toHaveLength(0)
  expect((await db.select().from(youtubeHistory)).map(r => [r.videoId, r.header])).toHaveLength(4)
  // The same file again: skipped. A later export that overlaps: only the new entry.
  expect(await importYoutube(db, [{ filename: 'takeout-001.zip', bytes: zip }], storeDir)).toEqual({ entries: 0, new: 0, files: 0 })
  const later = [...json, { header: 'YouTube', title: 'Watched Snooze', titleUrl: 'https://www.youtube.com/watch?v=snooze44444', subtitles: [{ name: 'SZA' }], time: '2026-11-12T08:00:00Z' }]
  expect(await importYoutube(db, [{ filename: 'watch-history.json', bytes: new TextEncoder().encode(JSON.stringify(later)) }], storeDir)).toEqual({ entries: 5, new: 1, files: 1 })
})

test('rereadStoredTakeouts reads a stored file again', async () => {
  const db = await createTestDb()
  const dir = mkdtempSync(join(tmpdir(), 'pd-yt-re-'))
  const path = join(dir, 'abc.json')
  writeFileSync(path, raw)
  await db.insert(importFile).values({ source: 'youtube', filename: 'watch-history.json', sha256: 'abc', sizeBytes: raw.byteLength, storedPath: path, result: { plays: 3 } })
  expect(await rereadStoredTakeouts(db)).toEqual({ files: 1, entries: 4, new: 4 })
  expect(await db.select().from(youtubeHistory)).toHaveLength(4)
  expect(await rereadStoredTakeouts(db)).toEqual({ files: 1, entries: 4, new: 0 })
})
