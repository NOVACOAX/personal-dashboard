import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { createTestDb } from '../../helpers/db'
import { listEvents } from '../../../server/events/store'
import { snapshot } from '../../../server/db/schema'
import { historyRowToPlay, importSpotifyFiles } from '../../../server/sources/spotify/importHistory'

const fixture = (name: string) => readFileSync(join(__dirname, '../../fixtures/spotify', name))
const audio = fixture('Streaming_History_Audio_2024.json')
const rows = JSON.parse(audio.toString())
const all = () => ({ from: new Date('2024-01-01Z'), to: new Date('2025-01-01Z') })

test('extended history rows become plays incl. episode and local file', () => {
  const plays = rows.map(historyRowToPlay)
  expect(plays.map((p: { uri: string; type: string }) => [p.uri, p.type])).toEqual([
    ['spotify:track:111', 'track'], ['spotify:track:222', 'track'], ['spotify:episode:333', 'episode'],
    ['local:My Local Song:Local Artist', 'local'], ['spotify:track:111', 'track'],
  ])
  expect(plays[0]).toMatchObject({ origin: 'history', name: 'Track One', artists: [{ name: 'Artist A' }], album: 'Album A',
    endAt: new Date('2024-03-01T08:03:00Z'), msPlayed: 180000, extra: { platform: 'ios', skipped: false, reason_end: 'trackdone' } })
  expect(plays[2]).toMatchObject({ name: 'Episode 12', artists: [{ name: 'Some Show' }] })
  expect(JSON.stringify(plays)).not.toContain('203.0.113.9')
})

test('importing the same file twice is a no-op', async () => {
  const db = await createTestDb()
  const dir = mkdtempSync(join(tmpdir(), 'pd-'))
  const first = await importSpotifyFiles(db, [{ filename: 'Streaming_History_Audio_2024.json', bytes: audio }], dir)
  expect(first.files[0]).toMatchObject({ status: 'imported', plays: { saved: 5, replaced: 0 } })
  const second = await importSpotifyFiles(db, [{ filename: 'Streaming_History_Audio_2024.json', bytes: audio }], dir)
  expect(second.files[0].status).toBe('duplicate-file')
  expect(await listEvents(db, all())).toHaveLength(5)
})

test('overlapping second file with different bytes adds no duplicate plays', async () => {
  const db = await createTestDb()
  const dir = mkdtempSync(join(tmpdir(), 'pd-'))
  await importSpotifyFiles(db, [{ filename: 'Streaming_History_Audio_2024.json', bytes: audio }], dir)
  const more = [...rows, { ...rows[0], ts: '2024-03-02T08:00:00Z' }]
  const res = await importSpotifyFiles(db, [{ filename: 'Streaming_History_Audio_2024_1.json', bytes: Buffer.from(JSON.stringify(more)) }], dir)
  expect(res.files[0]).toMatchObject({ status: 'imported', plays: { saved: 1, replaced: 0 } })
  expect(await listEvents(db, all())).toHaveLength(6)
})

test('account data is stored raw and other files are ignored', async () => {
  const db = await createTestDb()
  const dir = mkdtempSync(join(tmpdir(), 'pd-'))
  const res = await importSpotifyFiles(db, [
    { filename: 'Userdata.json', bytes: fixture('Userdata.json') },
    { filename: 'ReadMeFirst.pdf', bytes: Buffer.from('%PDF') },
  ], dir)
  expect(res.files.map(f => f.status)).toEqual(['stored-raw', 'ignored'])
  const [s] = await db.select().from(snapshot)
  expect(s).toMatchObject({ source: 'spotify', kind: 'account:Userdata.json', data: { username: 'example' } })
})

test('a zip of the export is unpacked and each file imported', async () => {
  const db = await createTestDb()
  const dir = mkdtempSync(join(tmpdir(), 'pd-'))
  const zip = zipSync({ 'Spotify Extended Streaming History/Streaming_History_Audio_2024.json': new Uint8Array(audio), 'Spotify Account Data/Userdata.json': strToU8('{"username":"x"}') })
  const res = await importSpotifyFiles(db, [{ filename: 'my_spotify_data.zip', bytes: zip }], dir)
  expect(res.files.map(f => [f.filename, f.status])).toEqual([
    ['Streaming_History_Audio_2024.json', 'imported'], ['Userdata.json', 'stored-raw'],
  ])
})
