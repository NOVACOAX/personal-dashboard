import { createTestDb } from '../helpers/db'
import { getTvSettings, saveTvAddress, TvAddressBody, TV_DEFAULT_ADDRESS } from '../../server/settings/tv'
import { setSetting } from '../../server/settings/store'

test('the TV address defaults to the fixed LAN address', async () => {
  const db = await createTestDb()
  expect(await getTvSettings(db)).toEqual({ address: TV_DEFAULT_ADDRESS, status: null })
  expect(TV_DEFAULT_ADDRESS).toBe('192.168.1.20:5555')
})

test('a saved address and the last status are read back', async () => {
  const db = await createTestDb()
  await saveTvAddress(db, '10.0.0.7:5555')
  await setSetting(db, 'tv.status', { state: 'unauthorized', at: '2026-11-21T10:00:00.000Z' })
  expect(await getTvSettings(db)).toEqual({ address: '10.0.0.7:5555', status: { state: 'unauthorized', at: '2026-11-21T10:00:00.000Z' } })
})

test('the address must be host:port', () => {
  expect(TvAddressBody.parse({ address: ' 192.168.1.5:5555 ' })).toEqual({ address: '192.168.1.5:5555' })
  expect(TvAddressBody.parse({ address: 'tv.lan:5555' })).toEqual({ address: 'tv.lan:5555' })
  for (const address of ['192.168.1.5', '192.168.1.5:0', '192.168.1.5:70000', 'a b:5555', '-s:5555', '; rm -rf /:5555', '']) {
    expect(() => TvAddressBody.parse({ address }), address).toThrow()
  }
})
