import type { Db } from '../../server/db/client'
import { ingestHealth } from '../../server/health/ingest'
import { ingestScreentime } from '../../server/sources/screentime/ingest'
import { ingestAppEvent } from '../../server/sources/screentime/appEvents'
import { appUrls, setupCode } from '../../server/lib/appUrls'
import { createTestDb } from '../helpers/db'
import { callRoute, statusOf } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))

const DEFAULT_URLS = ['https://home-server.example.ts.net:10000', 'http://192.168.1.10:8790']
const device = { id: 7, name: 'android' }

afterEach(() => { delete process.env.APP_URLS })

it('the setup code carries both default addresses in order, the token and the name', () => {
  expect(JSON.parse(setupCode('pd_abc', 'android'))).toEqual({ v: 1, urls: DEFAULT_URLS, token: 'pd_abc', name: 'android' })
})

it('APP_URLS overrides the addresses', () => {
  process.env.APP_URLS = 'https://a.example:1, http://10.0.0.2:8790 '
  expect(appUrls()).toEqual(['https://a.example:1', 'http://10.0.0.2:8790'])
})

it('creating a token returns its setup code', async () => {
  db = await createTestDb()
  const r = await callRoute<{ token: string; setup: string }>('../../server/api/tokens/index.post.ts', { params: {}, body: { name: 'android' } })
  expect(JSON.parse(r.setup)).toMatchObject({ v: 1, token: r.token, name: 'android', urls: DEFAULT_URLS })
})

it('whoami returns the token name, and 401s without a device token', async () => {
  db = await createTestDb()
  expect(await callRoute('../../server/api/app/whoami.get.ts', { params: {}, context: { device } })).toEqual({ device })
  expect(await statusOf(callRoute('../../server/api/app/whoami.get.ts', { params: {}, context: {} }))).toBe(401)
})

it('status is empty for an unknown device and fills in after uploads', async () => {
  db = await createTestDb()
  const status = () => callRoute<Record<string, Record<string, string | null>>>('../../server/api/app/status.get.ts', { params: {}, query: { deviceId: 'android-1' }, context: { device } })
  expect(await status()).toEqual({ screentime: { lastIngestAt: null }, health: { lastIngestAt: null, newestBucket: null, oldestBucket: null }, app: null, shortcuts: null })
  await ingestScreentime(db, { helperVersion: 'android-app/1', sentAt: 1, devices: [{ id: 'android-1', name: 'android-pixel', platform: 'android', source: 'usagestats', sessions: [] }] })
  await ingestHealth(db, {
    appVersion: '1', sentAt: 1, device: { id: 'android-1', name: 'android-pixel', platform: 'android' },
    buckets: [{ metric: 'steps', start: 1_763_800_000, bucketSec: 60, value: 5 }, { metric: 'heart_rate', start: 1_763_000_000, bucketSec: 60, value: 60 }],
  }, new Date('2026-11-23T08:00:00Z'))
  const s = await status()
  expect(Date.parse(s.screentime!.lastIngestAt!)).toBeGreaterThan(0)
  expect(s.health).toEqual({ lastIngestAt: '2026-11-23T08:00:00.000Z', newestBucket: new Date(1_763_800_000_000).toISOString(), oldestBucket: new Date(1_763_000_000_000).toISOString() })
})

it('status needs a device token and a device id', async () => {
  db = await createTestDb()
  expect(await statusOf(callRoute('../../server/api/app/status.get.ts', { params: {}, query: { deviceId: 'x' }, context: {} }))).toBe(401)
  expect(await statusOf(callRoute('../../server/api/app/status.get.ts', { params: {}, query: {}, context: { device } }))).toBe(400)
})

it('status gives the last live app session from Shortcuts, for the app\'s "Test it" row', async () => {
  db = await createTestDb()
  const ev = (clientId: string, event: string, at: string) => ({ clientId, deviceId: 'ios-1', appName: 'Instagram', event, at, utcOffsetMin: 180 })
  await ingestAppEvent(db, ev('a', 'opened', '2026-11-24T10:38:00+03:00'))
  await ingestAppEvent(db, ev('b', 'closed', '2026-11-24T10:41:00+03:00'))
  const s = await callRoute<{ shortcuts: unknown }>('../../server/api/app/status.get.ts', { params: {}, query: { deviceId: 'ios-1' }, context: { device } })
  expect(s.shortcuts).toEqual({ app: 'Instagram', start: '2026-11-24T07:38:00.000Z', end: '2026-11-24T07:41:00.000Z', durationSec: 180 })
})
