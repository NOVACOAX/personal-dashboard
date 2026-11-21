import { createTestDb } from '../../helpers/db'
import { type NewEvent, listEvents, upsertEvents } from '../../../server/events/store'
import { runJob } from '../../../server/jobs/runner'
import { getSetting, setSetting } from '../../../server/settings/store'
import { parseIsoDuration, youtubeLengths } from '../../../server/sources/youtube/lengths'

const play = (videoId: string, at: string): NewEvent => ({
  source: 'youtube', kind: 'play', startAt: new Date(at), endAt: null, externalId: `${videoId}:${at}`, data: { videoId, title: videoId, channel: 'X' },
})
const all = { from: new Date('2026-11-01Z'), to: new Date('2026-11-30Z'), sources: ['youtube'] }

/** Answers videos.list with the given durations; ids not listed are missing (deleted or private). */
function youtubeApi(durations: Record<string, string>, categories: Record<string, string> = {}) {
  const calls: string[][] = []
  const fn = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    const ids = url.searchParams.get('id')!.split(',')
    calls.push(ids)
    expect(url.searchParams.get('key')).toBe('KEY')
    return new Response(JSON.stringify({
      items: ids.filter(id => durations[id]).map(id => ({ id, contentDetails: { duration: durations[id] }, snippet: { title: `T ${id}`, channelTitle: 'C', categoryId: categories[id] ?? '22' } })),
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch & { calls: string[][] }
  fn.calls = calls
  return fn
}

test('parseIsoDuration reads hours, minutes and seconds', () => {
  expect(parseIsoDuration('PT3M5S')).toBe(185)
  expect(parseIsoDuration('PT1H2M')).toBe(3720)
  expect(parseIsoDuration('P1DT1S')).toBe(86401)
  expect(parseIsoDuration('P0D')).toBe(0)
  expect(parseIsoDuration('nonsense')).toBeNull()
})

test('lengths fill end times from ISO durations', async () => {
  const db = await createTestDb()
  await setSetting(db, 'youtube.apiKey', 'KEY')
  await upsertEvents(db, [play('aaa', '2026-11-10T09:00:00.000Z'), play('aaa', '2026-11-11T09:00:00.000Z')])
  const fetch = youtubeApi({ aaa: 'PT3M5S' })
  const res = await runJob(db, youtubeLengths, { fetch, now: () => new Date('2026-11-12T00:00:00Z') })
  expect(res.stats).toEqual({ looked: 1, found: 1, missing: 0 })
  const events = await listEvents(db, all)
  for (const e of events) expect(e.endAt!.getTime() - e.startAt.getTime()).toBe(185_000)
})

test('missing videos are remembered and not retried for a week', async () => {
  const db = await createTestDb()
  await setSetting(db, 'youtube.apiKey', 'KEY')
  await upsertEvents(db, [play('gone', '2026-11-10T09:00:00.000Z')])
  const fetch = youtubeApi({})
  const at = (d: string) => () => new Date(d)
  expect((await runJob(db, youtubeLengths, { fetch, now: at('2026-11-12T00:00:00Z') })).stats).toEqual({ looked: 1, found: 0, missing: 1 })
  expect((await runJob(db, youtubeLengths, { fetch, now: at('2026-11-15T00:00:00Z') })).stats).toEqual({ looked: 0, found: 0, missing: 0 })
  expect((await runJob(db, youtubeLengths, { fetch, now: at('2026-11-19T01:00:00Z') })).stats).toEqual({ looked: 1, found: 0, missing: 1 })
  expect(fetch.calls).toEqual([['gone'], ['gone']])
  // The play still counts as a play, just without a length.
  expect((await listEvents(db, all))[0].endAt).toBeNull()
})

test('without a key the job skips', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [play('aaa', '2026-11-10T09:00:00.000Z')])
  const res = await runJob(db, youtubeLengths, { fetch: youtubeApi({}), now: () => new Date('2026-11-12T00:00:00Z') })
  expect(res.stats).toEqual({ skipped: 'no-api-key' })
})

test('saving a key checks it with Google first; a rejected key is not stored', async () => {
  const db = await createTestDb()
  const { saveYoutubeKey } = await import('../../../server/sources/youtube/key')
  const reject = (async () => new Response('{}', { status: 400 })) as unknown as typeof fetch
  await expect(saveYoutubeKey(db, 'BAD', reject)).rejects.toThrow('YouTube rejected this key')
  expect(await getSetting(db, 'youtube.apiKey')).toBeNull()
  await saveYoutubeKey(db, 'KEY', youtubeApi({ dQw4w9WgXcQ: 'PT3M33S' }))
  expect(await getSetting(db, 'youtube.apiKey')).toBe('KEY')
  await saveYoutubeKey(db, null, reject)
  expect(await getSetting(db, 'youtube.apiKey')).toBeNull()
})

test('history ids are looked up too, with their category', async () => {
  const db = await createTestDb()
  await setSetting(db, 'youtube.apiKey', 'KEY')
  const { youtubeHistory, youtubeVideo } = await import('../../../server/db/schema')
  await db.insert(youtubeHistory).values({ videoId: 'mixmixmix01', at: new Date('2026-11-10T09:00:00Z'), title: 'A mix', channel: 'DJ', header: 'YouTube' })
  const fetch = youtubeApi({ mixmixmix01: 'PT2H' }, { mixmixmix01: '10' })
  expect((await runJob(db, youtubeLengths, { fetch, now: () => new Date('2026-11-12T00:00:00Z') })).stats).toEqual({ looked: 1, found: 1, missing: 0 })
  const [v] = await db.select().from(youtubeVideo)
  expect(v).toMatchObject({ id: 'mixmixmix01', durationSec: 7200, categoryId: '10' })
})

test('a video with a length but no category is asked once more', async () => {
  const db = await createTestDb()
  await setSetting(db, 'youtube.apiKey', 'KEY')
  const { youtubeVideo } = await import('../../../server/db/schema')
  await upsertEvents(db, [play('old', '2026-11-10T09:00:00.000Z')])
  await db.insert(youtubeVideo).values({ id: 'old', title: 'T', channel: 'C', durationSec: 185, checkedAt: new Date('2026-11-01Z'), missing: false })
  const fetch = youtubeApi({ old: 'PT3M5S' }, { old: '10' })
  const at = () => new Date('2026-11-12T00:00:00Z')
  expect((await runJob(db, youtubeLengths, { fetch, now: at })).stats).toEqual({ looked: 1, found: 1, missing: 0 })
  expect((await runJob(db, youtubeLengths, { fetch, now: at })).stats).toEqual({ looked: 0, found: 0, missing: 0 })
})
