import { createTestDb } from '../helpers/db'
import { type NewEvent, upsertEvents } from '../../server/events/store'
import { setSetting } from '../../server/settings/store'
import { latestSnapshot, putSnapshot } from '../../server/snapshots/store'
import { buildToday } from '../../server/insights/today'
import { DEFAULT_DOOM_LIST, DoomSettingsSchema, getDoomSettings, withAndroidTwins } from '../../server/insights/doom'
import type { Tile, TodayView } from '../../shared/types/insights'

// Tests run in Africa/Nairobi (UTC+3): 09:00 local is 06:00Z.
const at = (date: string, hm: string) => new Date(`${date}T${hm}:00+03:00`)
const D = '2026-11-18'
const NOW = at(D, '18:00')
const tile = (v: TodayView, key: Tile['key']) => v.tiles.find(t => t.key === key)!

const coding = (id: string, date: string, s: string, e: string, project: string, extra: Record<string, unknown> = {}): NewEvent =>
  ({ source: 'wakatime', kind: 'coding', startAt: at(date, s), endAt: at(date, e), externalId: id, data: { project, ...extra } })
const app = (id: string, date: string, s: string, e: string, platform: 'macos' | 'ios', bundleId: string): NewEvent =>
  ({ source: 'screentime', kind: 'app', startAt: at(date, s), endAt: at(date, e), externalId: id, data: { platform, bundleId } })
const visit = (id: string, date: string, s: string, e: string, domain: string): NewEvent =>
  ({ source: 'web', kind: 'visit', startAt: at(date, s), endAt: at(date, e), externalId: id, data: { domain } })
const play = (id: string, s: string, e: string, artistId: string | null, name = 'Artist'): NewEvent => ({
  source: 'spotify', kind: 'play', startAt: at(D, s), endAt: at(D, e), externalId: id,
  data: { uri: `spotify:track:${id}`, name: id, artists: [artistId ? { uri: `spotify:artist:${artistId}`, name } : { name }], msPlayed: 1 },
})
const watch = (id: string, daysAgo: number, durationSec: number, data: Record<string, unknown>): NewEvent => {
  const start = new Date(NOW.getTime() - daysAgo * 86_400_000)
  return { source: 'jellyfin', kind: 'watch', startAt: start, endAt: new Date(start.getTime() + durationSec * 1000), externalId: id, data: { itemId: id, durationSec, ...data } }
}

test('buildToday on an empty database', async () => {
  const db = await createTestDb()
  const v = await buildToday(db, D, NOW)
  expect(v.date).toBe(D)
  expect(v.tiles.map(t => t.key)).toEqual(['coding', 'music', 'screen', 'doom', 'watching', 'steps'])
  expect(v.tiles.map(t => t.better)).toEqual(['more', 'neutral', 'less', 'less', 'less', 'more'])
  for (const t of v.tiles) {
    if (t.key === 'steps') expect(t).toMatchObject({ minutes: null, avg30: null, note: 'Comes with the phone app' })
    else expect(t).toMatchObject({ minutes: 0, avg30: 0 })
  }
  expect(v.coding).toEqual({ projects: [], aiLines: 0, humanLines: 0, aiCost: 0 })
  expect(v.screen).toEqual({ apps: [], doom: { appMinutes: 0, webMinutes: 0, limitMin: 60 } })
  expect(v.music).toEqual({ songs: 0, genres: [], artists: [] })
  expect(v.calendar).toEqual([])
  expect(v.body).toEqual({ lastWeighIn: null, lastWorkout: null })
  expect(v.watching).toEqual([])
  expect(v.steps.byHour).toEqual(Array(24).fill(0))
})

test('avg30 counts missing days as zero', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    coding('a', '2026-11-10', '09:00', '10:00', 'dash'),
    // Outside the 30 days before D: the day itself and 31 days back are not part of the average.
    coding('b', D, '09:00', '10:00', 'dash'),
    coding('c', '2026-10-18', '09:00', '10:00', 'dash'),
  ])
  const v = await buildToday(db, D, NOW)
  expect(tile(v, 'coding')).toMatchObject({ minutes: 60, avg30: 2 })
})

test('avg30 starts the 30-day window at local midnight', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    coding('in', '2026-10-19', '00:10', '00:40', 'dash'), // first local day of the window
    coding('out', '2026-10-18', '23:30', '23:50', 'dash'),
  ])
  expect(tile(await buildToday(db, D, NOW), 'coding').avg30).toBe(1)
})

test('doom minutes add the iPhone app and the Chrome site', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    app('ig', D, '10:00', '10:20', 'ios', 'com.burbn.instagram'),
    visit('x', D, '11:00', '11:17', 'x.com'),
    app('mac-ig', D, '12:00', '12:30', 'macos', 'com.burbn.instagram'), // Mac apps are not part of the doom tile
    visit('gh', D, '13:00', '13:10', 'github.com'),
  ])
  const v = await buildToday(db, D, NOW)
  expect(v.screen.doom).toEqual({ appMinutes: 20, webMinutes: 17, limitMin: 60 })
  expect(tile(v, 'doom')).toMatchObject({ minutes: 37, note: 'iPhone 20 m · Mac web 17 m' })
})

const tvPlay = (id: string, date: string, s: string, e: string, client: string): NewEvent =>
  ({ source: 'jellyfin', kind: 'watch', startAt: at(date, s), endAt: at(date, e), externalId: id, data: { name: 'Ep', series: 'Show', itemType: 'Episode', client, device: 'Living room' } })

test('Jellyfin on the TV counts as screen time and as watching; Jellyfin in a Mac browser is already Mac time', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    app('s', D, '09:00', '09:30', 'macos', 'com.apple.Safari'),
    tvPlay('tv1', D, '20:00', '20:45', 'Jellyfin Android TV'),
    tvPlay('web1', D, '10:00', '10:20', 'Jellyfin Web'),
    tvPlay('tvOld', '2026-11-10', '20:00', '21:00', 'Jellyfin Android TV'),
  ])
  const v = await buildToday(db, D, at(D, '23:00'))
  expect(tile(v, 'screen')).toMatchObject({ minutes: 75, note: 'Mac 30 m · iPhone 0 m · TV 45 m' })
  expect(tile(v, 'watching').minutes).toBe(65)
  expect(v.screen.apps).toContainEqual({ name: 'Jellyfin', device: 'TV', minutes: 45, doom: false })
  // One hour on the TV in the 30 days before: 2 minutes a day.
  expect(tile(v, 'screen').avg30).toBe(2)
})

test('screen tile is Mac plus iPhone and lists the top apps with devices', async () => {
  const db = await createTestDb()
  await setSetting(db, 'screentime.appNames', { 'com.apple.Safari': 'Safari' })
  await upsertEvents(db, [
    app('s', D, '09:00', '09:50', 'macos', 'com.apple.Safari'),
    app('u', D, '10:00', '10:30', 'macos', 'com.unknown.App'),
    app('ig', D, '11:00', '11:20', 'ios', 'com.burbn.instagram'),
    visit('gh', D, '12:00', '12:40', 'github.com'),
  ])
  const v = await buildToday(db, D, NOW)
  expect(tile(v, 'screen')).toMatchObject({ minutes: 100, note: 'Mac 1 h 20 m · iPhone 20 m' }) // web overlaps Chrome on the Mac
  expect(v.screen.apps).toEqual([
    { name: 'Safari', device: 'Mac', minutes: 50, doom: false },
    { name: 'github.com', device: 'Chrome on Mac', minutes: 40, doom: false },
    { name: 'com.unknown.App', device: 'Mac', minutes: 30, doom: false },
    { name: 'com.burbn.instagram', device: 'iPhone', minutes: 20, doom: true },
  ])
})

test('coding lists projects and sums the AI fields', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    coding('a', D, '09:00', '09:30', 'api', { ai_additions: 10, ai_deletions: 2, human_additions: 30, human_deletions: 4, ai_model_costs: { sonnet: 0.5, haiku: 0.25 } }),
    coding('b', D, '10:00', '11:00', 'dash', { ai_additions: 5, ai_model_costs: 0.1 }),
    coding('c', D, '12:00', '12:10', 'api'),
  ])
  const v = await buildToday(db, D, NOW)
  expect(v.coding).toEqual({ projects: [{ name: 'dash', minutes: 60 }, { name: 'api', minutes: 40 }], aiLines: 17, humanLines: 34, aiCost: 0.85 })
  expect(tile(v, 'coding')).toMatchObject({ minutes: 100, note: '2 projects' })
})

test('music lists genres split across the first artist and the top artists', async () => {
  const db = await createTestDb()
  await putSnapshot(db, { source: 'spotify', kind: 'artist:A1', takenOn: '2026-11-01', data: { id: 'A1', name: 'One', genres: ['indie', 'folk'], image: 'https://i/1' } })
  await putSnapshot(db, { source: 'spotify', kind: 'artist:A1', takenOn: '2026-11-10', data: { id: 'A1', name: 'One', genres: ['indie', 'folk'], image: 'https://i/1b' } })
  await putSnapshot(db, { source: 'spotify', kind: 'artist:A2', takenOn: '2026-11-10', data: { id: 'A2', name: 'Two', genres: ['indie'], image: null } })
  await upsertEvents(db, [
    play('p1', '09:00', '09:04', 'A1', 'One'), // 4 min -> 2 indie, 2 folk
    play('p2', '10:00', '10:06', 'A2', 'Two'), // 6 min -> 6 indie
    play('p3', '11:00', '11:03', 'A3', 'Three'), // no snapshot: counted as a song, no genres
    play('p4', '12:00', '12:02', null, 'Local'), // no artist id
  ])
  const v = await buildToday(db, D, NOW)
  expect(v.music.songs).toBe(4)
  expect(v.music.genres).toEqual([{ name: 'indie', minutes: 8 }, { name: 'folk', minutes: 2 }])
  expect(v.music.artists).toEqual([
    { id: 'A2', name: 'Two', image: null },
    { id: 'A1', name: 'One', image: '/api/images/spotify-artist/A1' },
    { id: 'A3', name: 'Three', image: null },
  ])
  expect(tile(v, 'music')).toMatchObject({ minutes: 15, note: '4 songs' })
})

test('calendar lists today in order and marks finished events', async () => {
  const db = await createTestDb()
  const ev = (id: string, s: string, e: string, title: string, extra: Record<string, unknown> = {}): NewEvent =>
    ({ source: 'calendar', kind: 'calendar', startAt: at(D, s), endAt: at(D, e), externalId: id, data: { title, location: null, allDay: false, ...extra } })
  await upsertEvents(db, [
    ev('b', '16:00', '17:00', 'Dentist', { location: 'Clinic' }),
    ev('a', '09:00', '09:30', 'Standup'),
    { source: 'calendar', kind: 'calendar', startAt: at(D, '00:00'), endAt: at('2026-11-19', '00:00'), externalId: 'd', data: { title: 'Holiday', location: null, allDay: true } },
  ])
  const v = await buildToday(db, D, at(D, '16:30'))
  expect(v.calendar).toEqual([
    { start: '2026-11-17T21:00:00.000Z', end: null, title: 'Holiday', location: null, done: false, externalId: 'd', seriesId: null, quiet: false, quietScope: null, counts: false },
    { start: '2026-11-18T06:00:00.000Z', end: '2026-11-18T06:30:00.000Z', title: 'Standup', location: null, done: true, externalId: 'a', seriesId: null, quiet: false, quietScope: null, counts: false },
    { start: '2026-11-18T13:00:00.000Z', end: '2026-11-18T14:00:00.000Z', title: 'Dentist', location: 'Clinic', done: false, externalId: 'b', seriesId: null, quiet: false, quietScope: null, counts: false },
  ])
})

test('calendar: which events count for reminders, and which are quiet', async () => {
  const db = await createTestDb()
  const mine = { own: true, response: 'accepted', allDay: false, location: null }
  await upsertEvents(db, [
    { source: 'calendar', kind: 'calendar', startAt: at(D, '09:00'), endAt: at(D, '10:00'), externalId: 'c:s_1', data: { title: 'Standup', seriesId: 's', ...mine } },
    { source: 'calendar', kind: 'calendar', startAt: at(D, '11:00'), endAt: at(D, '12:00'), externalId: 'c:one', data: { title: 'Dentist', seriesId: null, ...mine } },
    { source: 'calendar', kind: 'calendar', startAt: at(D, '13:00'), endAt: at(D, '14:00'), externalId: 'c:sh', data: { title: 'Shared', ...mine, own: false } },
  ])
  const { calendarQuiet } = await import('../../server/db/schema')
  await db.insert(calendarQuiet).values([{ key: 'series:c:s' }])
  const v = await buildToday(db, D, NOW)
  expect(v.calendar.map(c => [c.title, c.counts, c.quiet, c.quietScope, c.seriesId])).toEqual([
    ['Standup', true, true, 'series', 's'],
    ['Dentist', true, false, null, null],
    ['Shared', false, false, null, null],
  ])
})

test('body shows the latest weigh-in with its change and the latest workout', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    { source: 'opengym', kind: 'weigh-in', startAt: at('2026-11-10', '08:00'), externalId: 'w1', data: { weight: 81.2, unit: 'kg' } },
    { source: 'opengym', kind: 'weigh-in', startAt: at('2026-11-17', '08:00'), externalId: 'w2', data: { weight: 80.5, unit: 'kg' } },
    { source: 'opengym', kind: 'weigh-in', startAt: at('2026-11-19', '08:00'), externalId: 'w3', data: { weight: 70, unit: 'kg' } }, // after the day
    { source: 'opengym', kind: 'workout', startAt: at('2026-11-16', '18:00'), endAt: at('2026-11-16', '19:05'), externalId: 'o1', data: { name: 'Push', durationSec: 3900, volume: 5200 } },
    { source: 'opengym', kind: 'workout', startAt: at('2026-11-14', '18:00'), externalId: 'o0', data: { name: null, durationSec: null, volume: 100 } },
  ])
  const v = await buildToday(db, D, NOW)
  expect(v.body.lastWeighIn).toEqual({ at: '2026-11-17T05:00:00.000Z', weight: 80.5, unit: 'kg', change: -0.7 })
  expect(v.body.lastWorkout).toEqual({ at: '2026-11-16T15:00:00.000Z', name: 'Push', minutes: 65, volume: 5200 })
})

test('a single weigh-in has no change', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [{ source: 'opengym', kind: 'weigh-in', startAt: at('2026-11-17', '08:00'), externalId: 'w2', data: { weight: 80.5, unit: 'kg' } }])
  expect((await buildToday(db, D, NOW)).body.lastWeighIn).toMatchObject({ weight: 80.5, change: null })
})

test("Today's continue watching never guesses from Playback Reporting rows", async () => {
  // Short pieces of a finished film used to read as "a few minutes in" (the user, 2026-11-21). Without Jellyfin's
  // own state (here: not connected) there is nothing to continue; the rules are tested in continue.test.ts.
  const db = await createTestDb()
  await upsertEvents(db, [watch('film', 1, 84, { itemType: 'Movie', name: 'The Fall Guy', series: null, runtimeSec: 8786 })])
  expect((await buildToday(db, D, NOW)).watching).toEqual([])
})

test('doom settings round-trip', async () => {
  const db = await createTestDb()
  await setSetting(db, 'screentime.doomLimitMin', 45)
  expect((await getDoomSettings(db)).limitMin).toBe(45)
  expect((await buildToday(db, D, NOW)).screen.doom.limitMin).toBe(45)
})

test('a malformed stored doom list falls back to the default instead of failing', async () => {
  const db = await createTestDb()
  await setSetting(db, 'screentime.doomList', [{ label: 'Bad', bundleIds: 'nope', domains: ['https://x.com/path'] }])
  await setSetting(db, 'screentime.doomLimitMin', 'lots')
  expect(await getDoomSettings(db)).toEqual({ list: withAndroidTwins(DEFAULT_DOOM_LIST), limitMin: 60 })
  await expect(buildToday(db, D, NOW)).resolves.toBeDefined()
})

test('the doom schema accepts plain hosts only and lowercases them', () => {
  const entry = (domains: string[], label = 'X', bundleIds: string[] = []) => ({ list: [{ label, bundleIds, domains }], limitMin: 60 })
  expect(DoomSettingsSchema.parse(entry(['Reddit.COM'])).list[0].domains).toEqual(['reddit.com'])
  for (const bad of ['https://x.com', 'x.com/home', 'x.com:8080', 'localhost', 'a b.com', '']) {
    expect(DoomSettingsSchema.safeParse(entry([bad])).success, bad).toBe(false)
  }
  expect(DoomSettingsSchema.safeParse(entry([], '')).success).toBe(false)
  expect(DoomSettingsSchema.safeParse(entry([], 'x'.repeat(41))).success).toBe(false)
  expect(DoomSettingsSchema.safeParse(entry([], 'X', Array.from({ length: 21 }, (_, i) => `b${i}`))).success).toBe(false)
  expect(DoomSettingsSchema.safeParse({ list: [], limitMin: 4 }).success).toBe(false)
  expect(DoomSettingsSchema.safeParse({ list: [], limitMin: 601 }).success).toBe(false)
  expect(DoomSettingsSchema.safeParse({ list: [], limitMin: 7.5 }).success).toBe(false)
  expect(DoomSettingsSchema.safeParse({ list: Array.from({ length: 31 }, () => ({ label: 'X', bundleIds: [], domains: [] })), limitMin: 60 }).success).toBe(false)
})

test('latestSnapshot returns the newest by taken_on', async () => {
  const db = await createTestDb()
  expect(await latestSnapshot(db, 'spotify', 'artist:Z')).toBeNull()
  await putSnapshot(db, { source: 'spotify', kind: 'artist:Z', takenOn: '2026-11-10', data: { v: 2 } })
  await putSnapshot(db, { source: 'spotify', kind: 'artist:Z', takenOn: '2026-11-01', data: { v: 1 } })
  expect(await latestSnapshot<{ v: number }>(db, 'spotify', 'artist:Z')).toEqual({ data: { v: 2 }, takenOn: '2026-11-10' })
})

test('a hand-set app name shows on Today and in the timeline', async () => {
  const db = await createTestDb()
  await setSetting(db, 'screentime.appNames', { 'com.unknown.App': null })
  await setSetting(db, 'screentime.appNamesManual', { 'com.unknown.App': 'My App' })
  await upsertEvents(db, [app('u', D, '10:00', '10:30', 'macos', 'com.unknown.App')])
  const v = await buildToday(db, D, NOW)
  expect(v.screen.apps[0]).toMatchObject({ name: 'My App' })
  const day = await (await import('../../server/insights/day')).buildDay(db, D, NOW)
  expect(JSON.stringify(day)).toContain('My App')
})

describe('TV apps over ADB on Today', () => {
  const tvApp = (id: string, pkg: string, from: string, to: string): NewEvent => ({
    source: 'screentime', kind: 'app', externalId: `tv:${id}`, startAt: at(D, from), endAt: at(D, to), device: "Living Room TV",
    data: { bundleId: pkg, deviceId: 'tv', platform: 'androidtv' },
  })
  const jf = (id: string, from: string, to: string): NewEvent => ({
    source: 'jellyfin', kind: 'watch', externalId: id, startAt: at(D, from), endAt: at(D, to),
    data: { itemId: 'x', name: 'Ep', itemType: 'Episode', client: 'Jellyfin Android TV', device: 'TV', durationSec: 2400 },
  })

  test('a day with TV apps counts the TV from them; Watching still counts the Jellyfin play', async () => {
    const db = await createTestDb()
    await upsertEvents(db, [jf('p1', '20:00', '20:40'), tvApp('a', 'org.jellyfin.androidtv', '19:58', '20:42'), tvApp('b', 'com.google.android.youtube.tv', '21:00', '21:30')])
    const v = await buildToday(db, D, NOW)
    expect(tile(v, 'screen')).toMatchObject({ minutes: 74, note: 'Mac 0 m · iPhone 0 m · TV 1 h 14 m' })
    expect(tile(v, 'watching').minutes).toBe(40)
    expect(v.screen.apps).toEqual([
      { name: 'Jellyfin', device: 'TV', minutes: 44, doom: false },
      { name: 'YouTube', device: 'TV', minutes: 30, doom: false },
    ])
  })

  test('a day before the first TV app still counts Jellyfin on the TV', async () => {
    const db = await createTestDb()
    await upsertEvents(db, [jf('p1', '20:00', '20:40'), { ...tvApp('later', 'com.netflix.ninja', '10:00', '11:00'), startAt: at('2026-11-19', '10:00'), endAt: at('2026-11-19', '11:00') }])
    const v = await buildToday(db, D, NOW)
    expect(tile(v, 'screen')).toMatchObject({ minutes: 40 })
    expect(v.screen.apps).toEqual([{ name: 'Jellyfin', device: 'TV', minutes: 40, doom: false }])
  })
})
