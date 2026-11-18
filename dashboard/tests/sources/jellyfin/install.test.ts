import { fakeFetch } from '../../helpers/fetch'
import { jellyfinClient } from '../../../server/sources/jellyfin/client'
import { ensurePlaybackReporting } from '../../../server/sources/jellyfin/install'

const cfg = { baseUrl: 'http://jf', apiKey: 'k' }

test('installs Playback Reporting and restarts Jellyfin when it is missing', async () => {
  const fetch = fakeFetch({ '/Plugins': [{ Name: 'TheTVDB', Version: '22.0.0.0' }], '/Packages/Installed/Playback%20Reporting': { status: 204 }, '/System/Restart': { status: 204 } })
  expect(await ensurePlaybackReporting(jellyfinClient(cfg, fetch))).toBe('installed-restarting')
  expect(fetch.calls.map(c => [c.init?.method ?? 'GET', new URL(c.url).pathname])).toEqual([
    ['GET', '/Plugins'], ['POST', '/Packages/Installed/Playback%20Reporting'], ['POST', '/System/Restart'],
  ])
})

test('does nothing when the plugin is already there', async () => {
  const fetch = fakeFetch({ '/Plugins': [{ Name: 'Playback Reporting', Version: '16.0.0.0' }] })
  expect(await ensurePlaybackReporting(jellyfinClient(cfg, fetch))).toBe('present')
  expect(fetch.calls).toHaveLength(1)
})
