import { createTestDb } from '../../helpers/db'
import { fakeFetch } from '../../helpers/fetch'
import { listEvents } from '../../../server/events/store'
import { runJob } from '../../../server/jobs/runner'
import { getSetting, setSetting } from '../../../server/settings/store'
import { ingestScreentime, screentimeToEvents } from '../../../server/sources/screentime/ingest'
import { makeScreentimeAppNames } from '../../../server/sources/screentime/names'

const T = Date.parse('2026-11-18T08:00:00Z') / 1000
const payload = (over: Record<string, unknown> = {}) => ({
  helperVersion: '1.0.0', sentAt: T + 3600,
  devices: [
    { id: 'MAC-UUID', name: 'My-MacBook-Pro', platform: 'macos', osBuild: 'Version 27.2.1', source: 'knowledgeC:/app/usage',
      sessions: [{ bundleId: 'com.microsoft.VSCode', start: T, end: T + 600 }] },
    { id: '10CEE6DB-E903-47E4-BF71-7C93D7EE85FA', name: 'iPhone', platform: 'ios', osBuild: '24A446', source: 'biome:App.InFocus',
      sessions: [{ bundleId: 'com.burbn.instagram', start: T + 60, end: T + 360.5 }] },
  ],
  names: { 'com.microsoft.VSCode': 'Visual Studio Code' },
  ...over,
})
const day = { from: new Date('2026-11-18Z'), to: new Date('2026-11-19Z') }

test('sessions map to app events with device and duration', () => {
  const ev = screentimeToEvents(payload() as never)
  expect(ev[1]).toMatchObject({
    source: 'screentime', kind: 'app', device: 'iPhone', externalId: `10CEE6DB-E903-47E4-BF71-7C93D7EE85FA:com.burbn.instagram:${T + 60}`,
    startAt: new Date((T + 60) * 1000), endAt: new Date((T + 360.5) * 1000),
    data: { bundleId: 'com.burbn.instagram', deviceId: '10CEE6DB-E903-47E4-BF71-7C93D7EE85FA', platform: 'ios', durationSec: 300.5 },
  })
})

test('same session re-sent is stored once', async () => {
  const db = await createTestDb()
  expect(await ingestScreentime(db, payload())).toEqual({ ok: true, stored: 2, skipped: 0, icons: 0 })
  await ingestScreentime(db, payload())
  expect(await listEvents(db, day)).toHaveLength(2)
  expect(await getSetting(db, 'screentime.lastIngestAt')).toBeTruthy()
})

test('mac app names from the payload are saved and merged', async () => {
  const db = await createTestDb()
  await setSetting(db, 'screentime.appNames', { 'com.burbn.instagram': 'Instagram' })
  await ingestScreentime(db, payload())
  expect(await getSetting(db, 'screentime.appNames')).toEqual({ 'com.burbn.instagram': 'Instagram', 'com.microsoft.VSCode': 'Visual Studio Code' })
})

test('a malformed payload is rejected', async () => {
  const db = await createTestDb()
  await expect(ingestScreentime(db, { devices: [{ id: 'x', sessions: [{ bundleId: 1 }] }] })).rejects.toThrow()
})

test('app-name job looks up only unnamed ids, and caches not-found for a week', async () => {
  const db = await createTestDb()
  await ingestScreentime(db, payload())
  const fetch = fakeFetch({
    'bundleId=com.burbn.instagram': { resultCount: 1, results: [{ trackName: 'Instagram', artworkUrl512: 'https://is1-ssl.mzstatic.com/i.jpg' }] },
  })
  const job = makeScreentimeAppNames()
  const now = () => new Date('2026-11-18T10:00:00Z')
  expect((await runJob(db, job, { fetch, now })).stats).toEqual({ looked: 1, found: 1, failed: 0 })
  expect(fetch.calls.map(c => new URL(c.url).searchParams.get('bundleId'))).toEqual(['com.burbn.instagram'])
  expect(await getSetting(db, 'screentime.appNames')).toMatchObject({ 'com.burbn.instagram': 'Instagram' })

  await ingestScreentime(db, payload({ devices: [{ ...payload().devices[1], sessions: [{ bundleId: 'com.unknown.app', start: T, end: T + 10 }] }], names: {} }))
  const missing = fakeFetch({ 'bundleId=com.unknown.app': { resultCount: 0, results: [] } })
  expect((await runJob(db, job, { fetch: missing, now })).stats).toEqual({ looked: 1, found: 0, failed: 0 })
  expect((await runJob(db, job, { fetch: missing, now })).stats).toEqual({ looked: 0, found: 0, failed: 0 })
  const weekLater = () => new Date('2026-11-26T10:00:00Z')
  expect((await runJob(db, job, { fetch: missing, now: weekLater })).stats).toEqual({ looked: 1, found: 0, failed: 0 })
})

test('app-name job caps lookups per run', async () => {
  const db = await createTestDb()
  const sessions = Array.from({ length: 5 }, (_, i) => ({ bundleId: `com.app${i}`, start: T + i, end: T + i + 10 }))
  await ingestScreentime(db, payload({ devices: [{ ...payload().devices[1], sessions }], names: {} }))
  const fetch = fakeFetch({ 'itunes.apple.com': { resultCount: 0, results: [] } })
  expect((await runJob(db, makeScreentimeAppNames({ maxPerRun: 2, sleep: async () => {} }), { fetch })).stats).toEqual({ looked: 2, found: 0, failed: 0 })
})

test('app-name job keeps App Store artwork, and fetches it once for iPhone apps named before it was kept', async () => {
  const db = await createTestDb()
  await setSetting(db, 'screentime.appNames', { 'com.burbn.instagram': 'Instagram' })
  await ingestScreentime(db, payload())
  const fetch = fakeFetch({ 'bundleId=com.burbn.instagram': { resultCount: 1, results: [{ trackName: 'Instagram', artworkUrl512: 'https://is1-ssl.mzstatic.com/x/512x512bb.jpg' }] } })
  const job = makeScreentimeAppNames()
  const now = () => new Date('2026-11-18T10:00:00Z')
  // The Mac app (named by the helper) is never sent to the App Store.
  expect((await runJob(db, job, { fetch, now })).stats).toEqual({ looked: 1, found: 1, failed: 0 })
  expect(await getSetting(db, 'screentime.appArt')).toEqual({ 'com.burbn.instagram': 'https://is1-ssl.mzstatic.com/x/512x512bb.jpg' })
  expect((await runJob(db, job, { fetch, now })).stats).toEqual({ looked: 0, found: 0, failed: 0 })
})
