import type { Db } from '../../server/db/client'
import { getSetting, setSetting } from '../../server/settings/store'
import { createTestDb } from '../helpers/db'
import { callRoute, statusOf } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))

const KEYS = {
  'source.jellyfin': { baseUrl: 'http://j', apiKey: 'k', userId: 'u' },
  'source.immich': { baseUrl: 'http://i', apiKey: 'k' },
  'source.kavita': { baseUrl: 'http://k', apiKey: 'k' },
  'source.opengym': { file: 'user.json', webUrl: 'http://opengym.home' },
  'wakatime.apiKey': 'waka_secret',
  'youtube.apiKey': 'yt_secret',
  'spotify.client': { clientId: 'sc', clientSecret: 'ss' },
  'spotify.token': { refreshToken: 'r', accessToken: 'a', expiresAt: 1, scope: '' },
  'spotify.status': 'connected',
  'google.client': { clientId: 'gc', clientSecret: 'gs' },
  'google.token': { refreshToken: 'r', accessToken: 'a', expiresAt: 1, scope: '' },
  'google.status': 'connected',
} as const

async function seed() {
  db = await createTestDb()
  for (const [k, v] of Object.entries(KEYS)) await setSetting(db, k, v)
}
const snapshot = async () => Object.fromEntries(await Promise.all(Object.keys(KEYS).map(async k => [k, await getSetting(db, k)])))

const ROUTES: Record<string, string> = {
  jellyfin: 'jellyfin/index.delete.ts',
  opengym: 'opengym/index.delete.ts',
  wakatime: 'wakatime.delete.ts',
  youtube: 'youtube.delete.ts',
}
const del = (provider: string) =>
  callRoute(`../../server/api/sources/${ROUTES[provider] ?? '[provider].delete.ts'}`, { params: { provider } })

// What each Disconnect changes; every other key stays as it was.
const EXPECT: Record<string, Record<string, unknown>> = {
  jellyfin: { 'source.jellyfin': null },
  immich: { 'source.immich': null },
  kavita: { 'source.kavita': null },
  // openGym needs no key (it's read from disk), so "disconnected" is remembered rather than cleared.
  opengym: { 'source.opengym': { disabled: true } },
  wakatime: { 'wakatime.apiKey': null },
  youtube: { 'youtube.apiKey': null },
  spotify: { 'spotify.token': null, 'spotify.status': 'not-configured' },
  google: { 'google.token': null, 'google.status': 'not-configured' },
}

describe('Disconnect', () => {
  for (const [provider, changes] of Object.entries(EXPECT)) {
    test(`${provider} clears exactly its keys`, async () => {
      await seed()
      const before = await snapshot()
      expect(await del(provider)).toEqual({ ok: true })
      expect(await snapshot()).toEqual({ ...before, ...changes })
    })
  }

  test('OAuth keeps the client id and secret', async () => {
    await seed()
    await del('spotify')
    expect(await getSetting(db, 'spotify.client')).toEqual({ clientId: 'sc', clientSecret: 'ss' })
  })

  test('an unknown provider is a 404', async () => {
    await seed()
    const before = await snapshot()
    expect(await statusOf(del('nope'))).toBe(404)
    expect(await snapshot()).toEqual(before)
  })
})
