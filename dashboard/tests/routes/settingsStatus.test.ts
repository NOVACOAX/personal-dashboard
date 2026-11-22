import type { Db } from '../../server/db/client'
import { setSetting } from '../../server/settings/store'
import { createTestDb } from '../helpers/db'
import { callRoute } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))
vi.mock('../../server/sources/opengym/read', () => ({ listStateFiles: async () => ['state-user.json'] }))

type Status = { opengym: { configured: boolean; disabled: boolean; files: string[] } }
const status = () => callRoute<Status>('../../server/api/settings/status.get.ts', { params: {} })

test('openGym says when it was disconnected', async () => {
  db = await createTestDb()
  expect((await status()).opengym).toMatchObject({ disabled: false, files: ['state-user.json'] })
  await setSetting(db, 'source.opengym', { disabled: true })
  expect((await status()).opengym.disabled).toBe(true)
  await setSetting(db, 'source.opengym', { file: 'state-user.json', disabled: false })
  expect((await status()).opengym.disabled).toBe(false)
})

test('Settings never receives a key, secret or token', async () => {
  db = await createTestDb()
  const secrets = ['waka_SECRET_1', 'yt_SECRET_2', 'sp_SECRET_3', 'tok_SECRET_4', 'jf_SECRET_5']
  await setSetting(db, 'wakatime.apiKey', secrets[0])
  await setSetting(db, 'youtube.apiKey', secrets[1])
  await setSetting(db, 'spotify.client', { clientId: 'visible-id', clientSecret: secrets[2] })
  await setSetting(db, 'spotify.token', { refreshToken: secrets[3], accessToken: secrets[3], expiresAt: 1, scope: '' })
  await setSetting(db, 'source.jellyfin', { baseUrl: 'http://j', apiKey: secrets[4] })
  const body = JSON.stringify(await status())
  for (const s of secrets) expect(body).not.toContain(s)
  expect(body).toContain('visible-id')
})
