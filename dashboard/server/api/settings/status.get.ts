import { getDb } from '../../db/client'
import { getSetting } from '../../settings/store'
import type { SpotifyClientConfig } from '../../sources/spotify/auth'

export default defineEventHandler(async () => {
  const db = getDb()
  const client = await getSetting<SpotifyClientConfig>(db, 'spotify.client')
  return {
    wakatime: {
      configured: Boolean(await getSetting(db, 'wakatime.apiKey')),
      backfill: { done: Boolean(await getSetting(db, 'wakatime.backfill.done')), oldest: await getSetting<string>(db, 'wakatime.backfill.oldest') },
    },
    spotify: {
      clientConfigured: Boolean(client),
      clientId: client?.clientId ?? null,
      status: (await getSetting<string>(db, 'spotify.status')) ?? 'not-configured',
      lastLiveAt: await getSetting<string>(db, 'spotify.lastLiveAt'),
    },
  }
})
