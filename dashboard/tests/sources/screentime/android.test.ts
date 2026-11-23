import { createTestDb } from '../../helpers/db'
import { listEvents } from '../../../server/events/store'
import { getSetting, setSetting } from '../../../server/settings/store'
import { ingestScreentime } from '../../../server/sources/screentime/ingest'
import { laneOf } from '../../../server/insights/lanes'
import { buildToday } from '../../../server/insights/today'
import { buildApps, buildScreenSummary } from '../../../server/insights/screentime'

const T = Date.parse('2026-11-18T08:00:00Z') / 1000
type S = { bundleId: string; start: number; end: number }
const androidPayload = ({ sessions = [{ bundleId: 'com.instagram.android', start: T, end: T + 600 }] }: { sessions?: S[] }) => ({
  helperVersion: 'android-app/1.0.0', sentAt: T + 3600,
  devices: [{ id: 'android-1', name: 'android-pixel', platform: 'android', osBuild: '16', source: 'usagestats', sessions }],
  names: { 'com.instagram.android': 'Instagram' },
})
const macPayload = () => ({
  helperVersion: '1.0.0', sentAt: T + 3600,
  devices: [
    { id: 'mac-1', name: 'Mac', platform: 'macos', osBuild: '27.2', source: 'knowledgeC', sessions: [{ bundleId: 'com.microsoft.VSCode', start: T, end: T + 60 }] },
    { id: 'iphone-1', name: 'iPhone', platform: 'ios', osBuild: '24A', source: 'biome', sessions: [] },
  ],
})
const window = { from: new Date((T - 1) * 1000), to: new Date((T + 601) * 1000) }

it('stores android sessions in the android lane', async () => {
  const db = await createTestDb()
  await ingestScreentime(db, androidPayload({}))
  const [e] = await listEvents(db, window)
  expect(e!.data).toMatchObject({ platform: 'android', bundleId: 'com.instagram.android', durationSec: 600 })
  expect(laneOf(e!)).toBe('android')
})

it('keeps the android device when the Mac helper uploads afterwards', async () => {
  const db = await createTestDb()
  await setSetting(db, 'screentime.devices', [{ id: 'tv-1', name: 'TV', platform: 'androidtv', osBuild: null }])
  await ingestScreentime(db, androidPayload({}))
  await ingestScreentime(db, macPayload())
  const devices = await getSetting<{ id: string }[]>(db, 'screentime.devices')
  expect(devices!.map(d => d.id).sort()).toEqual(['android-1', 'iphone-1', 'mac-1', 'tv-1'])
})

it('records when each device last sent screen time', async () => {
  const db = await createTestDb()
  await ingestScreentime(db, androidPayload({}))
  const devices = await getSetting<Record<string, { name: string; platform: string; lastScreentimeAt?: string }>>(db, 'app.devices')
  expect(devices!['android-1']).toMatchObject({ name: 'android-pixel', platform: 'android' })
  expect(Date.parse(devices!['android-1']!.lastScreentimeAt!)).toBeGreaterThan(0)
})

it('re-sending a longer copy of an open session updates it instead of adding one', async () => {
  const db = await createTestDb()
  await ingestScreentime(db, androidPayload({}))
  await ingestScreentime(db, androidPayload({ sessions: [{ bundleId: 'com.instagram.android', start: T, end: T + 900 }] }))
  const rows = await listEvents(db, { from: window.from, to: new Date((T + 901) * 1000) })
  expect(rows).toHaveLength(1)
  expect(rows[0]!.data).toMatchObject({ durationSec: 900 })
})

it('today counts android minutes in the screen tile and android doom apps in the doom tile', async () => {
  const db = await createTestDb()
  await setSetting(db, 'screentime.doomList', [{ label: 'Instagram', bundleIds: ['com.burbn.instagram', 'com.instagram.android'], domains: ['instagram.com'] }])
  await ingestScreentime(db, androidPayload({}))
  const today = await buildToday(db, '2026-11-18', new Date('2026-11-18T12:00:00Z'))
  const screen = today.tiles.find(t => t.key === 'screen')!
  expect(screen.minutes).toBe(10)
  expect(screen.note).toContain('Android 10 m')
  const doom = today.tiles.find(t => t.key === 'doom')!
  expect(doom.minutes).toBe(10)
  expect(doom.note).toContain('Android 10 m')
  expect(today.screen.apps[0]).toMatchObject({ name: 'Instagram', device: 'Android', minutes: 10, doom: true })
})

it('the screen time page shows the android phone as its own device', async () => {
  const db = await createTestDb()
  await ingestScreentime(db, androidPayload({}))
  const s = await buildScreenSummary(db, '2026-11-18', '2026-11-18', 'all')
  expect(s.tiles.total.value).toBe(10)
  expect(s.tiles.android.value).toBe(10)
  expect(s.devices.find(d => d.key === 'android')).toMatchObject({ label: 'Android', minutes: 10 })
  const only = await buildScreenSummary(db, '2026-11-18', '2026-11-18', 'android')
  expect(only.tiles.total.value).toBe(10)
  const apps = await buildApps(db, '2026-11-18', '2026-11-18', 'android')
  expect(apps[0]).toMatchObject({ bundleId: 'com.instagram.android', device: 'Android', minutes: 10 })
})

it('the app-name job never asks the App Store about android packages (the phone sends their names)', async () => {
  const { makeScreentimeAppNames } = await import('../../../server/sources/screentime/names')
  const { runJob } = await import('../../../server/jobs/runner')
  const { fakeFetch } = await import('../../helpers/fetch')
  const db = await createTestDb()
  await ingestScreentime(db, androidPayload({ sessions: [{ bundleId: 'com.unnamed.android', start: T, end: T + 60 }] }))
  const job = makeScreentimeAppNames({ sleep: async () => {} })
  expect((await runJob(db, job, { fetch: fakeFetch({}), now: () => new Date('2026-11-18T10:00:00Z') })).stats).toMatchObject({ looked: 0 })
})

it('android apps count as doom-scrolling under a saved list that has only the iPhone ids', async () => {
  const { getDoomSettings, doomLabel } = await import('../../../server/insights/doom')
  const db = await createTestDb()
  await setSetting(db, 'screentime.doomList', [
    { label: 'Instagram', bundleIds: ['com.burbn.instagram'], domains: ['instagram.com'] },
    { label: 'YouTube', bundleIds: ['com.google.ios.youtube'], domains: ['youtube.com'] },
  ])
  const { list } = await getDoomSettings(db)
  const ev = (bundleId: string) => ({ source: 'screentime', kind: 'app', data: { bundleId, platform: 'android' } }) as never
  expect(doomLabel(ev('com.instagram.android'), list)).toBe('Instagram')
  expect(doomLabel(ev('com.google.android.youtube'), list)).toBe('YouTube')
  expect(doomLabel(ev('com.whatsapp'), list)).toBeNull()
})

it('the default doom list includes the Android apps', async () => {
  const { getDoomSettings, doomLabel } = await import('../../../server/insights/doom')
  const { list } = await getDoomSettings(await createTestDb())
  for (const pkg of ['com.instagram.android', 'com.twitter.android', 'com.reddit.frontpage', 'com.google.android.youtube', 'com.zhiliaoapp.musically']) {
    expect(doomLabel({ source: 'screentime', kind: 'app', data: { bundleId: pkg } } as never, list), pkg).not.toBeNull()
  }
})
