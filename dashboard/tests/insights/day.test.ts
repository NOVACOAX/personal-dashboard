import { createTestDb } from '../helpers/db'
import { type NewEvent, upsertEvents } from '../../server/events/store'
import { setSetting } from '../../server/settings/store'
import { forgetExcluded } from '../../server/sources/jellyfin/excluded'
import { buildDay } from '../../server/insights/day'
import { dayWindow } from '../../server/insights/window'
import type { DayView, LaneKey } from '../../shared/types/insights'

// Tests run in Africa/Nairobi (UTC+3): 09:00 local is 06:00Z.
const at = (date: string, hm: string) => new Date(`${date}T${hm}:00+03:00`)
const D = '2026-11-18'
const lane = (v: DayView, key: LaneKey) => v.lanes.find(l => l.key === key)!

const play = (id: string, start: string, end: string, artist = 'Artist'): NewEvent => ({
  source: 'spotify', kind: 'play', startAt: at(D, start), endAt: at(D, end), externalId: id,
  data: { origin: 'live', uri: `spotify:track:${id}`, type: 'track', name: id, artists: [{ name: artist }], album: null, msPlayed: 180_000 },
})

test('dayWindow runs from local midnight to the next', () => {
  expect(dayWindow(D)).toEqual({ from: new Date('2026-11-17T21:00:00.000Z'), to: new Date('2026-11-18T21:00:00.000Z') })
})

test('buildDay returns empty lanes for a day with no events', async () => {
  const db = await createTestDb()
  const v = await buildDay(db, D, at(D, '12:00'))
  expect(v.date).toBe(D)
  expect(v.lanes.map(l => l.key)).toEqual(['calendar', 'coding', 'music', 'watching', 'reading', 'workout', 'mac', 'iphone', 'android', 'web', 'photos', 'journal', 'weighin'])
  expect(v.lanes.map(l => l.label)).toEqual(['Calendar', 'Coding', 'Music', 'Watching', 'Reading', 'Workouts', 'Mac', 'iPhone', 'Android', 'Websites', 'Photos', 'Journal', 'Weigh-in'])
  for (const l of v.lanes) expect(l).toMatchObject({ minutes: 0, count: 0, blocks: [], pins: [] })
  expect(v.feed).toEqual([])
  expect(v.stays).toEqual([])
  expect(v.photos).toEqual({ clusters: [], unplaced: [], videos: {} })
})

test('blocks are clipped to the local day', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [{ source: 'wakatime', kind: 'coding', startAt: at('2026-11-17', '23:50'), endAt: at(D, '00:20'), externalId: 'c1', data: { project: 'dash' } }])
  const v = await buildDay(db, D, at(D, '12:00'))
  expect(lane(v, 'coding').minutes).toBe(20)
  expect(lane(v, 'coding').blocks).toHaveLength(1)
  expect(lane(v, 'coding').blocks[0]).toMatchObject({ start: '2026-11-17T21:00:00.000Z', end: '2026-11-17T21:20:00.000Z', label: 'dash' })
  // The previous day sees the other 10 minutes.
  const prev = await buildDay(db, '2026-11-17', at(D, '12:00'))
  expect(lane(prev, 'coding').minutes).toBe(10)
})

test('coding blocks are labelled by the project with most time, others in detail', async () => {
  const db = await createTestDb()
  const c = (id: string, s: string, e: string, project: string): NewEvent => ({ source: 'wakatime', kind: 'coding', startAt: at(D, s), endAt: at(D, e), externalId: id, data: { project } })
  await upsertEvents(db, [c('a', '09:00', '09:10', 'api'), c('b', '09:12', '09:40', 'dash'), c('c', '09:41', '09:45', 'api')])
  const b = lane(await buildDay(db, D, at(D, '12:00')), 'coding').blocks
  expect(b).toHaveLength(1)
  expect(b[0]).toMatchObject({ label: 'dash', detail: 'api' })
})

test('songs within five minutes merge into one block', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [play('a', '09:00', '09:03', 'Bjork'), play('b', '09:04', '09:07', 'Bjork'), play('c', '09:20', '09:23', 'Sade')])
  const l = lane(await buildDay(db, D, at(D, '12:00')), 'music')
  expect(l.blocks).toHaveLength(2)
  expect(l.blocks[0]).toMatchObject({ label: '2 songs', detail: 'Bjork' })
  expect(l.blocks[1].label).toBe('1 song')
  expect(l.count).toBe(3)
  expect(l.minutes).toBe(9)
})

test('jellyfin audio goes to music, episodes to watching', async () => {
  const db = await createTestDb()
  const j = (id: string, s: string, e: string, data: Record<string, unknown>): NewEvent => ({ source: 'jellyfin', kind: 'watch', startAt: at(D, s), endAt: at(D, e), externalId: id, data })
  await upsertEvents(db, [
    j('song', '08:00', '08:04', { name: 'Track', itemType: 'Audio' }),
    j('ep', '20:00', '20:45', { name: 'Hello', itemType: 'Episode', series: 'Severance', season: 2, episode: 3 }),
    j('film', '22:00', '23:30', { name: 'Heat', itemType: 'Movie' }),
  ])
  const v = await buildDay(db, D, at(D, '23:59'))
  expect(lane(v, 'music').blocks).toHaveLength(1)
  expect(lane(v, 'watching').blocks.map(b => b.label)).toEqual(['Severance S2E3', 'Heat'])
  expect(lane(v, 'watching').minutes).toBe(135)
})

test('screen time splits by platform and marks doom', async () => {
  const db = await createTestDb()
  await setSetting(db, 'screentime.appNames', { 'com.burbn.instagram': 'Instagram app', 'com.microsoft.VSCode': null })
  const s = (id: string, platform: string, bundleId: string, st: string, en: string): NewEvent => ({ source: 'screentime', kind: 'app', startAt: at(D, st), endAt: at(D, en), externalId: id, data: { bundleId, platform } })
  await upsertEvents(db, [s('i', 'ios', 'com.burbn.instagram', '21:00', '21:20'), s('m', 'macos', 'com.microsoft.VSCode', '10:00', '11:00')])
  const v = await buildDay(db, D, at(D, '23:00'))
  expect(lane(v, 'iphone').blocks).toHaveLength(1)
  expect(lane(v, 'iphone').blocks[0]).toMatchObject({ label: 'Instagram app', doom: true })
  expect(lane(v, 'iphone').minutes).toBe(20)
  expect(lane(v, 'mac').blocks[0]).toMatchObject({ label: 'com.microsoft.VSCode', doom: false })
})

test('a block is doom only when at least half its minutes are doom', async () => {
  const db = await createTestDb()
  const w = (id: string, domain: string, st: string, en: string): NewEvent => ({ source: 'web', kind: 'visit', startAt: at(D, st), endAt: at(D, en), externalId: id, data: { domain } })
  await upsertEvents(db, [w('a', 'm.youtube.com', '10:00', '10:10'), w('b', 'github.com', '10:10', '10:30'), w('c', 'reddit.com', '14:00', '14:10'), w('d', 'github.com', '14:10', '14:15')])
  const b = lane(await buildDay(db, D, at(D, '23:00')), 'web').blocks
  expect(b.map(x => [x.label, x.doom])).toEqual([['github.com', false], ['reddit.com', true]])
})

test('photos share a pin within ten minutes; weigh-ins are pins', async () => {
  const db = await createTestDb()
  const p = (id: string, t: string, extra: Record<string, unknown> = {}): NewEvent => ({ source: 'immich', kind: 'photo', startAt: at(D, t), externalId: id, data: { assetId: id, personIds: [], ...extra } })
  await upsertEvents(db, [
    p('p1', '10:00', { personIds: ['x'] }), p('p2', '10:08', { personIds: ['x', 'y'] }), p('p3', '10:30'),
    { source: 'opengym', kind: 'weigh-in', startAt: at(D, '07:30'), externalId: 'w1', data: { weight: 72.4, unit: 'kg' } },
  ])
  const v = await buildDay(db, D, at(D, '23:00'))
  const photos = lane(v, 'photos')
  expect(photos.blocks).toEqual([])
  expect(photos.minutes).toBe(0)
  expect(photos.count).toBe(3)
  expect(photos.pins.map(x => x.label)).toEqual(['2 photos', '1 photo'])
  expect(lane(v, 'weighin').pins.map(x => x.label)).toEqual(['72.4 kg'])
  const item = v.feed.find(f => f.lane === 'photos')!
  expect(item).toMatchObject({ title: '2 photos', minutes: null, photoIds: ['p1', 'p2'], personIds: ['x', 'y'] })
})

test('calendar events are never merged', async () => {
  const db = await createTestDb()
  const c = (id: string, st: string, en: string, title: string, location: string | null): NewEvent => ({ source: 'calendar', kind: 'calendar', startAt: at(D, st), endAt: at(D, en), externalId: id, data: { title, location, allDay: false } })
  await upsertEvents(db, [c('a', '09:00', '10:00', 'Standup', 'Zoom'), c('b', '10:00', '11:00', 'Review', null)])
  const b = lane(await buildDay(db, D, at(D, '23:00')), 'calendar').blocks
  expect(b).toHaveLength(2)
  expect(b[0]).toMatchObject({ label: 'Standup', detail: 'Zoom' })
  expect(b[1].detail).toBeUndefined()
})

const stay = (id: string, st: Date, en: Date | null, data: Record<string, unknown> = {}): NewEvent => ({
  source: 'owntracks', kind: 'stay', startAt: st, endAt: en, externalId: id, data: { lat: -1.28, lon: 36.82, place: 'Nairobi', minutes: 0, ...data },
})

test('a stay still running is shown up to now', async () => {
  const db = await createTestDb()
  const now = at(D, '21:40')
  await upsertEvents(db, [stay('s1', at(D, '19:35'), new Date(now.getTime() - 5 * 60_000))])
  const v = await buildDay(db, D, now)
  expect(v.stays).toHaveLength(1)
  expect(v.stays[0]).toMatchObject({ running: true, end: now.toISOString(), start: at(D, '19:35').toISOString(), minutes: 125, name: 'Nairobi', placeId: null, isHome: false, lat: -1.28, lon: 36.82 })
  // Arrival only: a running stay has not departed.
  expect(v.feed.filter(f => f.lane === 'place').map(f => f.title)).toEqual(['Arrived at Nairobi'])
})

const point = (id: string, t: Date, lat = -1.28, lon = 36.82): NewEvent => ({
  source: 'owntracks', kind: 'location', startAt: t, endAt: null, device: 'android', externalId: id, data: { lat, lon, acc: 10 },
})

test('a stay whose phone was last seen still there runs to now, even when the stays job ran an hour ago', async () => {
  const db = await createTestDb()
  const now = at(D, '12:40')
  // The hourly job saved the stay ending at 12:06; the phone has since reported from the same spot.
  await upsertEvents(db, [stay('s1', at(D, '08:00'), at(D, '12:06')), point('p1', at(D, '12:06')), point('p2', at(D, '12:20'))])
  const v = await buildDay(db, D, now)
  expect(v.stays[0]).toMatchObject({ running: true, end: now.toISOString() })
})

test('a quiet phone at the same place keeps the stay running for up to 12 hours', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [stay('s1', at(D, '08:00'), at(D, '09:00')), point('p1', at(D, '09:00'))])
  expect((await buildDay(db, D, at(D, '20:00'))).stays[0]).toMatchObject({ running: true })
  expect((await buildDay(db, D, at(D, '21:30'))).stays[0]).toMatchObject({ running: false, end: at(D, '09:00').toISOString() })
})

test('an earlier visit to the same place is not running', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    stay('s1', at(D, '08:00'), at(D, '09:00')), stay('s2', at(D, '09:30'), at(D, '10:00'), { lat: -1.30, lon: 36.80 }),
    stay('s3', at(D, '10:30'), at(D, '12:06')), point('p1', at(D, '12:20')),
  ])
  expect((await buildDay(db, D, at(D, '12:40'))).stays.map(s => s.running)).toEqual([false, false, true])
})

test('a stay is not running once the phone was last seen somewhere else', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [stay('s1', at(D, '08:00'), at(D, '12:06')), point('p1', at(D, '12:06')), point('p2', at(D, '12:20'), -1.30, 36.80)])
  expect((await buildDay(db, D, at(D, '12:40'))).stays[0]).toMatchObject({ running: false })
})

test('a finished stay gives arrival and departure feed items, sorted with blocks', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [stay('s1', at(D, '08:00'), at(D, '10:00')), play('a', '09:00', '09:03')])
  const v = await buildDay(db, D, at(D, '21:00'))
  expect(v.stays[0]).toMatchObject({ running: false, minutes: 120 })
  expect(v.feed.map(f => [f.lane, f.title])).toEqual([['place', 'Arrived at Nairobi'], ['music', '1 song'], ['place', 'Left Nairobi']])
  expect(v.feed.map(f => f.at)).toEqual([...v.feed.map(f => f.at)].sort())
})

test('a stay across midnight has an arrival only on its first day and a departure only on its last', async () => {
  const db = await createTestDb()
  const now = at(D, '12:00')
  await upsertEvents(db, [stay('night', at('2026-11-17', '22:00'), at(D, '07:00'))])
  const titles = (v: DayView) => v.feed.filter(f => f.lane === 'place').map(f => f.title)

  const prev = await buildDay(db, '2026-11-17', now)
  expect(titles(prev)).toEqual(['Arrived at Nairobi'])
  expect(prev.stays[0]).toMatchObject({ running: false, minutes: 120 })

  const day = await buildDay(db, D, now)
  expect(titles(day)).toEqual(['Left Nairobi'])
  expect(day.feed[0].at).toBe(at(D, '07:00').toISOString())
  expect(day.stays[0]).toMatchObject({ start: '2026-11-17T21:00:00.000Z', minutes: 420 })
})

test('the day says which of its photos are videos, and how long each is', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    { source: 'immich', kind: 'photo', startAt: at(D, '10:00'), externalId: 'p1', data: { assetId: 'p1', personIds: [] } },
    { source: 'immich', kind: 'video', startAt: at(D, '10:05'), endAt: at(D, '10:06'), externalId: 'v1', data: { assetId: 'v1', personIds: [], durationSec: 42.4 } },
    { source: 'immich', kind: 'video', startAt: at(D, '11:00'), externalId: 'v2', data: { assetId: 'v2', personIds: [] } },
  ])
  const v = await buildDay(db, D, at(D, '23:00'))
  expect(v.photos.videos).toEqual({ v1: 42.4, v2: 0 })
})

describe('what is playing now shows in the lanes before it is saved', () => {
  const NOW = at(D, '21:00')
  const iso = (hm: string) => at(D, hm).toISOString()
  const live = { uri: 'spotify:track:L', meta: { uri: 'spotify:track:L', type: 'track', name: 'Live Song', artists: [{ uri: 'a', name: 'Mumford & Sons' }], album: 'P', durationMs: 300_000, deviceType: 'Computer' }, startedAt: at(D, '20:57').getTime(), lastSeenAt: at(D, '21:00').getTime(), lastProgressMs: 180_000, playedMs: 180_000 }
  const episode = {
    source: 'jellyfin', kind: 'episode', title: 'The Return', subtitle: 'Slow Horses · S2 E5', image: null, isPlaying: true, progressMs: 0, durationMs: 3_000_000,
    device: "Living Room TV", client: 'Jellyfin Android TV', sampledAt: iso('21:00'), link: null, pausedSince: null, startedAt: iso('20:30'),
    item: { id: 'ep5', type: 'Episode', series: 'Slow Horses', season: 2, episode: 5 },
  }

  test('the song playing now and the episode on the TV', async () => {
    const db = await createTestDb()
    await setSetting(db, 'spotify.live', live)
    await setSetting(db, 'spotify.now', { sample: { isPlaying: true }, at: iso('21:00'), pausedSince: null })
    await setSetting(db, 'jellyfin.now', { items: [episode], at: iso('21:00') })
    const v = await buildDay(db, D, NOW)
    expect(lane(v, 'music').blocks).toMatchObject([{ start: iso('20:57'), end: iso('21:00'), label: '1 song', detail: 'Mumford & Sons' }])
    expect(lane(v, 'music').minutes).toBe(3)
    expect(lane(v, 'watching').blocks).toMatchObject([{ start: iso('20:30'), end: iso('21:00'), label: 'Slow Horses S2E5' }])
    expect(lane(v, 'watching').minutes).toBe(30)
  })

  test('a stale sample, a past day, or a play Jellyfin already saved adds nothing', async () => {
    const db = await createTestDb()
    await setSetting(db, 'spotify.live', { ...live, lastSeenAt: at(D, '20:50').getTime() })
    await setSetting(db, 'spotify.now', { sample: { isPlaying: true }, at: iso('20:50'), pausedSince: null })
    await setSetting(db, 'jellyfin.now', { items: [episode], at: iso('21:00') })
    await upsertEvents(db, [{ source: 'jellyfin', kind: 'watch', externalId: 'pr:9', startAt: at(D, '20:30'), endAt: at(D, '20:59'), data: { itemId: 'ep5', name: 'The Return', itemType: 'Episode', series: 'Slow Horses', season: 2, episode: 5 } }])
    const v = await buildDay(db, D, NOW)
    expect(lane(v, 'music').blocks).toEqual([])
    expect(lane(v, 'watching').blocks).toHaveLength(1) // the saved play only
    const yesterday = await buildDay(db, '2026-11-17', NOW)
    expect(lane(yesterday, 'watching').blocks).toEqual([])
  })

  test('a paused song ends where it was last heard', async () => {
    const db = await createTestDb()
    await setSetting(db, 'spotify.live', { ...live, lastSeenAt: at(D, '20:59').getTime() })
    await setSetting(db, 'spotify.now', { sample: { isPlaying: false }, at: iso('21:00'), pausedSince: iso('21:00') })
    expect(lane(await buildDay(db, D, NOW), 'music').blocks).toMatchObject([{ start: iso('20:57'), end: iso('20:59') }])
  })
})

test("a trailer is not in the watching lane", async () => {
  const db = await createTestDb()
  forgetExcluded()
  await setSetting(db, 'jellyfin.excludedItemIds', { libraries: ['Trailers'], ids: ['tr1'], at: '2026-11-18T00:00:00Z' })
  const w = (id: string, itemId: string, s: string, e: string): NewEvent => ({
    source: 'jellyfin', kind: 'watch', startAt: at(D, s), endAt: at(D, e), externalId: id,
    data: { itemId, name: itemId, itemType: 'Movie', client: 'Jellyfin Android TV', device: 'TV', durationSec: 600 },
  })
  await upsertEvents(db, [w('a', 'film1', '20:00', '21:00'), w('b', 'tr1', '21:10', '21:13')])
  const v = await buildDay(db, D, at(D, '23:00'))
  expect(lane(v, 'watching').blocks.map(b => b.refs.length)).toEqual([1])
  expect(lane(v, 'watching').minutes).toBe(60)
})
