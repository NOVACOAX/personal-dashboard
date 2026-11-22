import { createTestDb } from '../../helpers/db'
import type { Db } from '../../../server/db/client'
import { youtubeHistory, youtubeVideo } from '../../../server/db/schema'
import { type NewEvent, listEvents, upsertEvents } from '../../../server/events/store'
import { deriveFromHistory } from '../../../server/sources/youtube/derive'

const NOW = new Date('2026-11-21T12:00:00Z')
const all = { from: new Date('2026-01-01Z'), to: new Date('2026-12-31Z'), sources: ['youtube'] }
async function history(db: Db, rows: { id: string; at: string; title?: string; header?: string }[]) {
  await db.insert(youtubeHistory).values(rows.map(r => ({ videoId: r.id, at: new Date(r.at), title: r.title ?? r.id, channel: 'Ch', header: r.header ?? 'YouTube' })))
}
async function videos(db: Db, rows: { id: string; sec?: number | null; cat?: string | null; missing?: boolean }[]) {
  await db.insert(youtubeVideo).values(rows.map(r => ({ id: r.id, title: r.id, channel: 'Ch', durationSec: r.sec ?? null, categoryId: r.cat ?? null, checkedAt: NOW, missing: r.missing ?? false })))
}
const seconds = (e: { startAt: Date; endAt: Date | null }) => ((e.endAt?.getTime() ?? 0) - e.startAt.getTime()) / 1000

test('an entry ends at its length or the next entry', async () => {
  const db = await createTestDb()
  await history(db, [{ id: 'mix00000001', at: '2026-11-20T20:00:00Z' }, { id: 'vid00000002', at: '2026-11-20T20:05:00Z' }])
  await videos(db, [{ id: 'mix00000001', sec: 7200, cat: '22' }, { id: 'vid00000002', sec: 240, cat: '22' }])
  const r = await deriveFromHistory(db, NOW)
  expect(r).toEqual({ music: 0, watch: 2, live: 0, waiting: 0 })
  const [mix, vid] = await listEvents(db, all)
  expect(mix).toMatchObject({ kind: 'watch', externalId: 'takeout:mix00000001:2026-11-20T20:00:00.000Z', data: { videoId: 'mix00000001', device: 'other', origin: 'takeout', owner: 'mine', seconds: 300 } })
  expect(seconds(mix!)).toBe(300)
  expect(seconds(vid!)).toBe(240)
})

test('no length: the next entry, at most 10 minutes', async () => {
  const db = await createTestDb()
  await history(db, [{ id: 'aaa00000001', at: '2026-11-20T20:00:00Z' }, { id: 'bbb00000002', at: '2026-11-20T21:00:00Z' }])
  await videos(db, [{ id: 'aaa00000001', cat: '22' }, { id: 'bbb00000002', missing: true }])
  await deriveFromHistory(db, NOW)
  const [a, b] = await listEvents(db, all)
  expect(seconds(a!)).toBe(600)
  // A video the Data API no longer has (deleted or private) is not music and has no length.
  expect(b).toMatchObject({ kind: 'watch' })
  expect(seconds(b!)).toBe(600)
})

test('category 10 goes to music, others to watching, unknown waits', async () => {
  const db = await createTestDb()
  await history(db, [
    { id: 'song0000001', at: '2026-11-20T20:00:00Z' }, { id: 'talk0000002', at: '2026-11-20T20:10:00Z' },
    { id: 'wait0000003', at: '2026-11-20T20:20:00Z' }, { id: 'ytm00000004', at: '2026-11-20T20:30:00Z', header: 'YouTube Music' },
  ])
  await videos(db, [{ id: 'song0000001', sec: 200, cat: '10' }, { id: 'talk0000002', sec: 300, cat: '27' }])
  expect(await deriveFromHistory(db, NOW)).toEqual({ music: 2, watch: 1, live: 0, waiting: 1 })
  const evs = await listEvents(db, all)
  expect(evs.map(e => [e.kind, e.externalId])).toEqual([
    ['play', 'song0000001:2026-11-20T20:00:00.000Z'],
    ['watch', 'takeout:talk0000002:2026-11-20T20:10:00.000Z'],
    ['play', 'ytm00000004:2026-11-20T20:30:00.000Z'],
  ])
  // Its category arrives later: the next run picks the waiting entry up.
  await videos(db, [{ id: 'wait0000003', sec: 100, cat: '22' }])
  expect(await deriveFromHistory(db, NOW)).toMatchObject({ waiting: 0, watch: 2 })
  expect(await listEvents(db, all)).toHaveLength(4)
})

test('the existing YouTube Music plays keep their ids', async () => {
  const db = await createTestDb()
  const old: NewEvent = { source: 'youtube', kind: 'play', startAt: new Date('2026-11-10T09:52:01.123Z'), endAt: null, externalId: 'bad11111111:2026-11-10T09:52:01.123Z', data: { videoId: 'bad11111111', title: 'Bad Energy', channel: 'Bien' } }
  await upsertEvents(db, [old])
  await history(db, [{ id: 'bad11111111', at: '2026-11-10T09:52:01.123Z', header: 'YouTube Music' }])
  await deriveFromHistory(db, NOW)
  const evs = await listEvents(db, all)
  expect(evs.map(e => e.externalId)).toEqual(['bad11111111:2026-11-10T09:52:01.123Z'])
})

test('a later run looks only past the cursor, with the entry before it', async () => {
  const db = await createTestDb()
  await history(db, [{ id: 'one00000001', at: '2026-11-01T20:00:00Z' }])
  await videos(db, [{ id: 'one00000001', sec: 3600, cat: '22' }, { id: 'two00000002', sec: 100, cat: '22' }])
  await deriveFromHistory(db, NOW)
  await history(db, [{ id: 'two00000002', at: '2026-11-01T20:10:00Z' }])
  expect(await deriveFromHistory(db, NOW)).toMatchObject({ watch: 2 })
  const [one] = await listEvents(db, all)
  expect(seconds(one!)).toBe(600)
})

test('youtube-reread runs once', async () => {
  const { runJob } = await import('../../../server/jobs/runner')
  const { youtubeReread } = await import('../../../server/sources/youtube/derive')
  const db = await createTestDb()
  const at = () => NOW
  expect((await runJob(db, youtubeReread, { fetch, now: at })).stats).toMatchObject({ files: 0, entries: 0, new: 0 })
  expect((await runJob(db, youtubeReread, { fetch, now: at })).stats).toEqual({ skipped: 'done' })
})

describe('live plays and Takeout count once', () => {
  const mac = (videoId: string, at: string, sec: number, title = 'T'): NewEvent => ({
    source: 'youtube', kind: 'watch', startAt: new Date(at), endAt: new Date(Date.parse(at) + sec * 1000), device: 'chrome-mac', externalId: `chrome-mac:yt:${videoId}:${Date.parse(at)}`,
    data: { videoId, title, channel: 'Ch', seconds: sec, device: 'mac', origin: 'extension', owner: 'mine' },
  })
  const tv = (title: string, at: string, sec: number): NewEvent => ({
    source: 'youtube', kind: 'watch', startAt: new Date(at), endAt: new Date(Date.parse(at) + sec * 1000), device: 'tv', externalId: `tv:${Date.parse(at)}`,
    data: { title, channel: 'Ch', seconds: sec, device: 'tv', origin: 'tv', owner: null },
  })

  test('a live event and its takeout entry count once', async () => {
    const db = await createTestDb()
    await upsertEvents(db, [mac('vid00000001', '2026-11-20T20:02:00Z', 200)])
    await history(db, [{ id: 'vid00000001', at: '2026-11-20T20:00:00Z' }])
    await videos(db, [{ id: 'vid00000001', sec: 600, cat: '22' }])
    expect(await deriveFromHistory(db, NOW)).toEqual({ music: 0, watch: 0, live: 1, waiting: 0 })
    const evs = await listEvents(db, all)
    expect(evs.map(e => e.externalId)).toEqual([`chrome-mac:yt:vid00000001:${Date.parse('2026-11-20T20:02:00Z')}`])
    expect(evs[0]!.data).toMatchObject({ owner: 'mine', matched: 'takeout' })
  })

  test('a TV span matches its takeout entry by title', async () => {
    const db = await createTestDb()
    await upsertEvents(db, [tv('Why Kenya Is BOOMING (2026)', '2026-11-20T19:40:00Z', 900)])
    await history(db, [{ id: 'kenya000001', at: '2026-11-20T19:50:00Z', title: 'why kenya is booming 2026' }])
    await videos(db, [{ id: 'kenya000001', sec: 1200, cat: '27' }])
    expect(await deriveFromHistory(db, NOW)).toMatchObject({ live: 1, watch: 0 })
    const [e] = await listEvents(db, all)
    expect(e!.data).toMatchObject({ videoId: 'kenya000001', owner: 'mine', matched: 'takeout' })
  })

  test('a live music video goes to music', async () => {
    const db = await createTestDb()
    await upsertEvents(db, [mac('song0000001', '2026-11-20T20:00:00Z', 200), mac('song0000002', '2026-11-20T21:00:00Z', 200)])
    await history(db, [{ id: 'song0000001', at: '2026-11-20T20:01:00Z' }])
    await videos(db, [{ id: 'song0000001', sec: 210, cat: '10' }, { id: 'song0000002', sec: 210, cat: '10' }])
    await deriveFromHistory(db, NOW)
    const evs = await listEvents(db, all)
    // Matched or not, a category-10 video watched live is music; no youtube/play is made for the matched entry.
    expect(evs.map(e => [e.kind, (e.data as { music?: boolean }).music])).toEqual([['watch', true], ['watch', true]])
  })

  test('an unmatched Takeout entry still counts', async () => {
    const db = await createTestDb()
    await upsertEvents(db, [mac('other000001', '2026-11-20T20:00:00Z', 200)])
    await history(db, [{ id: 'vid00000001', at: '2026-11-20T23:00:00Z' }])
    await videos(db, [{ id: 'vid00000001', sec: 300, cat: '22' }, { id: 'other000001', sec: 300, cat: '22' }])
    expect(await deriveFromHistory(db, NOW)).toMatchObject({ watch: 1, live: 0 })
    expect(await listEvents(db, all)).toHaveLength(2)
  })

  test('an entry derived before its live twin arrived is replaced by the live one', async () => {
    const db = await createTestDb()
    await history(db, [{ id: 'vid00000001', at: '2026-11-20T20:00:00Z' }])
    await videos(db, [{ id: 'vid00000001', sec: 600, cat: '22' }])
    await deriveFromHistory(db, NOW)
    await upsertEvents(db, [mac('vid00000001', '2026-11-20T20:05:00Z', 200)])
    expect(await deriveFromHistory(db, NOW)).toMatchObject({ live: 1, watch: 0 })
    expect((await listEvents(db, all)).map(e => e.externalId)).toEqual([`chrome-mac:yt:vid00000001:${Date.parse('2026-11-20T20:05:00Z')}`])
  })
})
