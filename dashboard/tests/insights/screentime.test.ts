import { createTestDb } from '../helpers/db'
import { type NewEvent, upsertEvents } from '../../server/events/store'
import { buildApps, buildDayHeat, buildDoom, buildHeat, buildScreenSummary, buildSites } from '../../server/insights/screentime'
import { setSetting } from '../../server/settings/store'

let n = 0
const app = (platform: 'ios' | 'macos', bundleId: string, at: string, min: number): NewEvent => ({
  source: 'screentime', kind: 'app', startAt: new Date(at), endAt: new Date(new Date(at).getTime() + min * 60_000),
  device: platform === 'ios' ? 'iPhone' : 'Mac', externalId: `s${n++}`, data: { bundleId, platform, deviceId: platform, durationSec: min * 60 },
})
const web = (domain: string, at: string, min: number): NewEvent => ({
  source: 'web', kind: 'visit', startAt: new Date(at), endAt: new Date(new Date(at).getTime() + min * 60_000), externalId: `w${n++}`, data: { domain, browser: 'chrome' },
})
const tv = (at: string, min: number): NewEvent => ({
  source: 'jellyfin', kind: 'watch', startAt: new Date(at), endAt: new Date(new Date(at).getTime() + min * 60_000), externalId: `j${n++}`,
  data: { itemId: 'x', name: 'Ep', itemType: 'Episode', client: 'Jellyfin Android TV', device: 'Living room TV', durationSec: min * 60 },
})

test('doom rows add the phone app and the Mac site for the same label', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    app('ios', 'com.burbn.instagram', '2026-11-10T08:00:00Z', 30),
    web('www.instagram.com', '2026-11-10T09:00:00Z', 12),
    web('reddit.com', '2026-11-11T09:00:00Z', 5),
    app('ios', 'com.burbn.instagram', '2026-10-20T08:00:00Z', 20), // the period before
    app('macos', 'com.apple.Safari', '2026-11-10T10:00:00Z', 50),
  ])
  const rows = await buildDoom(db, '2026-11-01', '2026-11-30')
  expect(rows[0]).toEqual({ label: 'Instagram', appMin: 30, webMin: 12, previous: 20, sub: 'phone app + instagram.com', icon: '/api/images/app-icon/com.burbn.instagram' })
  expect(rows[1]).toMatchObject({ label: 'Reddit', appMin: 0, webMin: 5, previous: 0 })
  expect(rows).toHaveLength(2)

  const s = await buildScreenSummary(db, '2026-11-01', '2026-11-30', 'all')
  expect(s.tiles.doom.value).toEqual({ minutes: 47, appMin: 30, webMin: 17 })
  expect(s.tiles.total.value).toBe(80) // Mac 50 + iPhone 30; websites are part of Mac time
  expect(s.tiles.web.value).toBe(17)
  const day = s.doomPerDay.find(d => d.date === '2026-11-10')!
  expect(day).toEqual({ date: '2026-11-10', appMin: 30, webMin: 12 })
  expect(s.limitMin).toBe(60)
})

test('TV plays count as screen time on their own device', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [tv('2026-11-10T18:00:00Z', 45), app('macos', 'com.apple.Safari', '2026-11-10T10:00:00Z', 15)])
  const s = await buildScreenSummary(db, '2026-11-01', '2026-11-30', 'all')
  expect(s.tiles.total.value).toBe(60)
  expect(s.devices.map(d => [d.key, d.minutes])).toEqual([['mac', 15], ['iphone', 0], ['android', 0], ['web', 0], ['tv', 45]])
  const apps = await buildApps(db, '2026-11-01', '2026-11-30', 'all')
  expect(apps.map(a => [a.name, a.device, a.minutes])).toEqual([['Jellyfin', 'TV', 45], ['com.apple.Safari', 'Mac', 15]])
  expect((await buildScreenSummary(db, '2026-11-01', '2026-11-30', 'tv')).tiles.total.value).toBe(45)
})

test('iPhone synced-to is the latest iPhone session date', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [app('ios', 'a', '2026-11-08T20:00:00Z', 5), app('ios', 'a', '2026-11-09T22:00:00Z', 5), app('macos', 'b', '2026-11-12T08:00:00Z', 5)])
  const s = await buildScreenSummary(db, '2026-11-01', '2026-11-30', 'all')
  expect(s.iphoneSyncedTo).toBe('2026-11-10') // 22:00 UTC is 01:00 the next day in Nairobi
})

test('heat averages minutes per weekday and hour', async () => {
  const db = await createTestDb()
  // 2–15 Nov 2026 holds two Mondays (2 and 9 Nov). Nairobi is UTC+3.
  await upsertEvents(db, [
    app('macos', 'x', '2026-11-02T06:00:00Z', 30), // Mon 09:00–09:30
    app('macos', 'x', '2026-11-09T06:30:00Z', 60), // Mon 09:30–10:30: 30 m at 09, 30 m at 10
    web('instagram.com', '2026-11-09T06:00:00Z', 10), // Mon 09:00, doom
  ])
  const heat = await buildHeat(db, '2026-11-02', '2026-11-15')
  expect(heat).toHaveLength(7 * 24)
  const mon9 = heat.find(h => h.weekday === 0 && h.hour === 9)!
  expect(mon9.minutes).toBe(30) // (30 + 30) / 2 Mondays; web time is inside Mac time
  expect(mon9.doomMinutes).toBe(5)
  expect(heat.find(h => h.weekday === 0 && h.hour === 10)!.minutes).toBe(15)
})

test('day heat: one cell per local date with minutes and doom minutes', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    app('macos', 'x', '2026-11-02T06:00:00Z', 30), // Mon 2 Nov
    web('instagram.com', '2026-11-02T07:00:00Z', 10), // doom, inside Mac time
    app('ios', 'com.burbn.instagram', '2026-11-04T20:30:00Z', 20), // 23:30 on Wed 4 Nov in Nairobi
  ])
  const cells = await buildDayHeat(db, '2026-11-02', '2026-11-04')
  expect(cells.map(c => c.date)).toEqual(['2026-11-02', '2026-11-03', '2026-11-04'])
  expect(cells[0]).toMatchObject({ minutes: 30, doomMinutes: 10, saved: true })
  expect(cells[1]).toMatchObject({ minutes: 0, doomMinutes: 0 })
  expect(cells[2]!.minutes).toBe(20)
})

test('day heat: days before screen time was first received are not saved', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [app('macos', 'x', '2026-11-03T06:00:00Z', 30)])
  const cells = await buildDayHeat(db, '2026-11-01', '2026-11-04')
  expect(cells.map(c => c.saved)).toEqual([false, false, true, true])
})

test('sites carry their favicon and the doom tag', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [web('github.com', '2026-11-10T09:00:00Z', 40), web('instagram.com', '2026-11-10T10:00:00Z', 5)])
  const sites = await buildSites(db, '2026-11-01', '2026-11-30')
  expect(sites).toEqual([
    { domain: 'github.com', minutes: 40, previous: 0, doom: false, icon: '/api/images/favicon/github.com' },
    { domain: 'instagram.com', minutes: 5, previous: 0, doom: true, icon: '/api/images/favicon/instagram.com' },
  ])
})

test('the apps list uses a hand-set name over the App Store name', async () => {
  const db = await createTestDb()
  await setSetting(db, 'screentime.appNames', { 'com.x': 'Store X' })
  await setSetting(db, 'screentime.appNamesManual', { 'com.x': 'Mine' })
  await upsertEvents(db, [app('ios', 'com.x', '2026-11-10T08:00:00Z', 10)])
  expect((await buildApps(db, '2026-11-01', '2026-11-30', 'all'))[0]).toMatchObject({ name: 'Mine' })
})

const tvApp = (pkg: string, at: string, min: number): NewEvent => ({
  source: 'screentime', kind: 'app', startAt: new Date(at), endAt: new Date(new Date(at).getTime() + min * 60_000),
  device: "Living Room TV", externalId: `tv:${pkg}:${n++}`, data: { bundleId: pkg, deviceId: 'tv', platform: 'androidtv', durationSec: min * 60 },
})

describe('TV apps over ADB', () => {
  // Jellyfin on the TV (45 m) on the 10th, before ADB; on the 12th both Jellyfin (40 m) and the apps (YouTube 30 m, Jellyfin app 40 m).
  const events = () => [
    tv('2026-11-10T18:00:00Z', 45),
    tv('2026-11-12T18:00:00Z', 40),
    tvApp('com.google.android.youtube.tv', '2026-11-12T17:00:00Z', 30),
    tvApp('org.jellyfin.androidtv', '2026-11-12T18:00:00Z', 40),
  ]

  test('from the first day with apps, TV time comes from them and not from Jellyfin; before it, Jellyfin still counts', async () => {
    const db = await createTestDb()
    await upsertEvents(db, events())
    const s = await buildScreenSummary(db, '2026-11-01', '2026-11-30', 'all')
    expect(s.devices.find(d => d.key === 'tv')!.minutes).toBe(45 + 70)
    expect(s.tiles.total.value).toBe(115)
    expect(s.tvFromApps).toBe(true)
    expect((await buildScreenSummary(db, '2026-11-01', '2026-11-11', 'all')).tvFromApps).toBe(false)
    const apps = await buildApps(db, '2026-11-01', '2026-11-30', 'tv')
    expect(apps.map(a => [a.name, a.device, a.minutes])).toEqual([['Jellyfin', 'TV', 85], ['YouTube', 'TV', 30]])
  })

  test('TV apps are never doom', async () => {
    const db = await createTestDb()
    await upsertEvents(db, [tvApp('com.google.android.youtube.tv', '2026-11-12T17:00:00Z', 30)])
    expect((await buildScreenSummary(db, '2026-11-01', '2026-11-30', 'all')).tiles.doom.value.minutes).toBe(0)
  })
})
