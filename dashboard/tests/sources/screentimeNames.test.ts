import { createTestDb } from '../helpers/db'
import { fakeFetch } from '../helpers/fetch'
import { runJob } from '../../server/jobs/runner'
import { getSetting } from '../../server/settings/store'
import { ingestScreentime } from '../../server/sources/screentime/ingest'
import { appNameFor, makeScreentimeAppNames } from '../../server/sources/screentime/names'

const T = Date.parse('2026-11-18T08:00:00Z') / 1000
const now = () => new Date('2026-11-18T10:00:00Z')
const iphoneApp = (bundleId: string) => ({
  helperVersion: '1.0.0', sentAt: T + 3600, names: {},
  devices: [{ id: '10CEE6DB-E903-47E4-BF71-7C93D7EE85FA', name: 'iPhone', platform: 'ios', osBuild: '24A446', source: 'biome:App.InFocus', sessions: [{ bundleId, start: T, end: T + 60 }] }],
})
const country = (url: string) => new URL(url).searchParams.get('country')

test('an app the US App Store does not know is looked up again in the Kenyan store at once', async () => {
  const db = await createTestDb()
  await ingestScreentime(db, iphoneApp('ke.co.safaricom.mpesa'))
  const fetch = fakeFetch({
    'country=ke': { resultCount: 1, results: [{ trackName: 'M-PESA', artworkUrl512: 'https://is1-ssl.mzstatic.com/mpesa.jpg' }] },
    'itunes.apple.com': { resultCount: 0, results: [] },
  })
  expect((await runJob(db, makeScreentimeAppNames(), { fetch, now })).stats).toEqual({ looked: 1, found: 1, failed: 0 })
  expect(fetch.calls.map(c => country(c.url))).toEqual([null, 'ke'])
  expect(await getSetting(db, 'screentime.appNames')).toEqual({ 'ke.co.safaricom.mpesa': 'M-PESA' })
  expect(await getSetting(db, 'screentime.appArt')).toEqual({ 'ke.co.safaricom.mpesa': 'https://is1-ssl.mzstatic.com/mpesa.jpg' })
})

test('missing from both stores: tried, and asked again only after a week', async () => {
  const db = await createTestDb()
  await ingestScreentime(db, iphoneApp('com.nowhere.app'))
  const fetch = fakeFetch({ 'itunes.apple.com': { resultCount: 0, results: [] } })
  expect((await runJob(db, makeScreentimeAppNames(), { fetch, now })).stats).toEqual({ looked: 1, found: 0, failed: 0 })
  expect(fetch.calls.map(c => country(c.url))).toEqual([null, 'ke'])
  expect(await getSetting(db, 'screentime.lookupTriedAt')).toEqual({ 'com.nowhere.app': now().toISOString() })
})

test('a US hit is not asked of the Kenyan store', async () => {
  const db = await createTestDb()
  await ingestScreentime(db, iphoneApp('com.burbn.instagram'))
  const fetch = fakeFetch({ 'itunes.apple.com': { resultCount: 1, results: [{ trackName: 'Instagram', artworkUrl512: 'https://is1-ssl.mzstatic.com/i.jpg' }] } })
  await runJob(db, makeScreentimeAppNames(), { fetch, now })
  expect(fetch.calls).toHaveLength(1)
})

test('a hand-set name wins over the App Store and the TV list', () => {
  expect(appNameFor('com.x', { manual: { 'com.x': 'X' }, store: { 'com.x': 'Store X' } })).toBe('X')
  expect(appNameFor('com.x', { manual: {}, store: { 'com.x': 'Store X' }, tv: { 'com.x': 'TV X' } })).toBe('Store X')
  expect(appNameFor('com.x', { manual: {}, store: { 'com.x': null }, tv: { 'com.x': 'TV X' } })).toBe('TV X')
  expect(appNameFor('com.x', { manual: { 'com.x': '' }, store: {} })).toBeNull()
})

test('TV packages are never sent to the App Store', async () => {
  const db = await createTestDb()
  const { upsertEvents } = await import('../../server/events/store')
  await upsertEvents(db, [{ source: 'screentime', kind: 'app', externalId: 'tv:x:1', startAt: new Date(T * 1000), endAt: new Date(T * 1000 + 60_000), data: { bundleId: 'com.netflix.ninja', deviceId: 'tv', platform: 'androidtv' } }])
  const fetch = fakeFetch({ 'itunes.apple.com': { resultCount: 0, results: [] } })
  expect((await runJob(db, makeScreentimeAppNames(), { fetch, now })).stats).toEqual({ looked: 0, found: 0, failed: 0 })
})
