import { sourceLinks } from '../../server/lib/sourceLinks'
import { setSourceConfig } from '../../server/lib/sourceConfig'
import { createTestDb } from '../helpers/db'

test('sourceLinks returns only addresses, trailing slash removed, never keys', async () => {
  const db = await createTestDb()
  await setSourceConfig(db, 'jellyfin', { baseUrl: 'http://jelly.home:8096/', apiKey: 'JELLY-SECRET-KEY', userId: 'u1' })
  await setSourceConfig(db, 'immich', { baseUrl: 'http://immich.home:2283', apiKey: 'IMMICH-SECRET-KEY' })
  await setSourceConfig(db, 'kavita', { baseUrl: 'http://kavita.home:5000//', apiKey: 'KAVITA-SECRET-KEY' })

  const links = await sourceLinks(db)
  expect(Object.keys(links).sort()).toEqual(['immich', 'jellyfin', 'kavita', 'opengym'])
  expect(links).toEqual({ jellyfin: 'http://jelly.home:8096', immich: 'http://immich.home:2283', kavita: 'http://kavita.home:5000', opengym: null })
  const json = JSON.stringify(links)
  expect(json).not.toContain('apiKey')
  for (const key of ['JELLY-SECRET-KEY', 'IMMICH-SECRET-KEY', 'KAVITA-SECRET-KEY']) expect(json).not.toContain(key)
})

test('sourceLinks gives null for a source that is not connected or has no usable address', async () => {
  const db = await createTestDb()
  await setSourceConfig(db, 'immich', { apiKey: 'IMMICH-SECRET-KEY' })
  expect(await sourceLinks(db)).toEqual({ jellyfin: null, immich: null, kavita: null, opengym: null })
})

test('opengym falls back to http://opengym.home when only its file is set', async () => {
  const db = await createTestDb()
  await setSourceConfig(db, 'opengym', { file: 'state-user.json', disabled: false })
  expect((await sourceLinks(db)).opengym).toBe('http://opengym.home')
})

test('opengym is null when not connected', async () => {
  const db = await createTestDb()
  await setSourceConfig(db, 'opengym', { disabled: true })
  expect((await sourceLinks(db)).opengym).toBeNull()
})

test("opengym's webUrl wins and loses its trailing slash", async () => {
  const db = await createTestDb()
  await setSourceConfig(db, 'opengym', { file: 'state-user.json', webUrl: 'https://gym.example.ts.net/' })
  expect((await sourceLinks(db)).opengym).toBe('https://gym.example.ts.net')
})
