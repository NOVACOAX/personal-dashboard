import { createTestDb } from '../../helpers/db'
import { fakeFetch } from '../../helpers/fetch'
import { getSetting, setSetting } from '../../../server/settings/store'
import { exchangeCode, getAccessToken, type SpotifyToken } from '../../../server/sources/spotify/auth'

const T0 = new Date('2026-11-17T10:00:00Z')
const now = () => T0

async function setup(token?: Partial<SpotifyToken>) {
  const db = await createTestDb()
  await setSetting(db, 'spotify.client', { clientId: 'cid', clientSecret: 'secret' })
  if (token) {
    await setSetting(db, 'spotify.token', { refreshToken: 'r1', accessToken: 'a1', expiresAt: T0.getTime() + 3_600_000, scope: 's', ...token })
    await setSetting(db, 'spotify.status', 'connected')
  }
  return db
}

test('exchangeCode stores the token and marks connected, using basic client auth', async () => {
  const db = await setup()
  const fetch = fakeFetch({ '/api/token': { access_token: 'a', refresh_token: 'r', expires_in: 3600, scope: 'x' } })
  await exchangeCode(db, 'code123', 'http://127.0.0.1:8888/callback', fetch, now)
  expect(await getSetting(db, 'spotify.token')).toEqual({ accessToken: 'a', refreshToken: 'r', expiresAt: T0.getTime() + 3_600_000, scope: 'x' })
  expect(await getSetting(db, 'spotify.status')).toBe('connected')
  const init = fetch.calls[0].init!
  expect((init.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from('cid:secret').toString('base64')}`)
  expect(String(init.body)).toContain('grant_type=authorization_code')
  expect(String(init.body)).toContain('code=code123')
})

test('cached token is returned without a request', async () => {
  const db = await setup()
  await setSetting(db, 'spotify.token', { refreshToken: 'r1', accessToken: 'a1', expiresAt: T0.getTime() + 120_000, scope: 's' })
  const fetch = fakeFetch({})
  expect(await getAccessToken(db, fetch, now)).toBe('a1')
  expect(fetch.calls).toHaveLength(0)
})

test('refresh keeps old refresh token when none returned', async () => {
  const db = await setup({ expiresAt: T0.getTime() + 30_000 })
  const fetch = fakeFetch({ '/api/token': { access_token: 'new', expires_in: 3600 } })
  expect(await getAccessToken(db, fetch, now)).toBe('new')
  expect(await getSetting<SpotifyToken>(db, 'spotify.token')).toMatchObject({ refreshToken: 'r1', accessToken: 'new' })
  expect(String(fetch.calls[0].init!.body)).toContain('grant_type=refresh_token')
})

test('invalid_grant marks reconnect-needed', async () => {
  const db = await setup({ expiresAt: 0 })
  const fetch = fakeFetch({ '/api/token': { status: 400, body: { error: 'invalid_grant' } } })
  await expect(getAccessToken(db, fetch, now)).rejects.toThrow('spotify:reconnect-needed')
  expect(await getSetting(db, 'spotify.status')).toBe('reconnect-needed')
})

test('not connected throws a clear error', async () => {
  const db = await setup()
  await expect(getAccessToken(db, fakeFetch({}), now)).rejects.toThrow('spotify:not-connected')
})

test('concurrent callers share one refresh request', async () => {
  const db = await setup({ expiresAt: 0 })
  const fetch = fakeFetch({ '/api/token': { access_token: 'new', refresh_token: 'r2', expires_in: 3600 } })
  const tokens = await Promise.all([getAccessToken(db, fetch, now), getAccessToken(db, fetch, now)])
  expect(tokens).toEqual(['new', 'new'])
  expect(fetch.calls).toHaveLength(1)
})
