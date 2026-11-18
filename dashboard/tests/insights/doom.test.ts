import { createTestDb } from '../helpers/db'
import { setSetting } from '../../server/settings/store'
import { DEFAULT_DOOM_LIST, doomLabel, getDoomSettings } from '../../server/insights/doom'
import type { EventRow } from '../../server/events/store'

const row = (source: string, data: Record<string, unknown>) => ({ source, kind: source === 'web' ? 'visit' : 'app', data }) as unknown as EventRow

test('doomLabel matches bundle ids and subdomains', () => {
  expect(doomLabel(row('web', { domain: 'm.youtube.com' }), DEFAULT_DOOM_LIST)).toBe('YouTube')
  expect(doomLabel(row('web', { domain: 'x.com' }), DEFAULT_DOOM_LIST)).toBe('X')
  expect(doomLabel(row('web', { domain: 'www.Reddit.com' }), DEFAULT_DOOM_LIST)).toBe('Reddit')
  expect(doomLabel(row('web', { domain: 'github.com' }), DEFAULT_DOOM_LIST)).toBeNull()
  expect(doomLabel(row('web', { domain: 'notyoutube.com' }), DEFAULT_DOOM_LIST)).toBeNull()
  expect(doomLabel(row('screentime', { bundleId: 'com.burbn.instagram' }), DEFAULT_DOOM_LIST)).toBe('Instagram')
  expect(doomLabel(row('screentime', { bundleId: 'com.microsoft.VSCode' }), DEFAULT_DOOM_LIST)).toBeNull()
})

test('getDoomSettings falls back to defaults', async () => {
  const db = await createTestDb()
  const s = await getDoomSettings(db)
  expect(s.limitMin).toBe(60)
  expect(s.list).toHaveLength(5)
})

test('getDoomSettings reads stored settings', async () => {
  const db = await createTestDb()
  await setSetting(db, 'screentime.doomLimitMin', 30)
  await setSetting(db, 'screentime.doomList', [{ label: 'Foo', bundleIds: [], domains: ['foo.com'] }])
  expect(await getDoomSettings(db)).toEqual({ limitMin: 30, list: [{ label: 'Foo', bundleIds: [], domains: ['foo.com'] }] })
})
