import type { Db } from '../../db/client'
import { defineJob } from '../../jobs/runner'
import { localDate } from '../../lib/dates'
import { getSetting, setSetting } from '../../settings/store'
import { type SpotifyStatus, getAccessToken } from './auth'
import { spotifyClient } from './client'
import { savePlays } from './plays'
import { recentToPlays } from './recent'
import { takeLibrarySnapshot } from './snapshot'

/** Null when Spotify was never connected (skip quietly). A dead connection still throws, so the job run shows it. */
export async function connectedClient(db: Db, fetchFn: typeof fetch, now: () => Date) {
  const status = await getSetting<SpotifyStatus>(db, 'spotify.status')
  if (status !== 'connected' && status !== 'reconnect-needed') return null
  return spotifyClient(await getAccessToken(db, fetchFn, now), fetchFn)
}

export const spotifyRecent = defineJob({
  name: 'spotify-recent',
  cron: '*/30 * * * *',
  async run({ db, fetch, now }) {
    const client = await connectedClient(db, fetch, now)
    if (!client) return { skipped: 'not-connected' }
    const cursor = await getSetting<number>(db, 'spotify.recent.cursor')
    const items = await client.recentlyPlayed(cursor ?? undefined)
    const r = await savePlays(db, recentToPlays(items))
    if (items.length) await setSetting(db, 'spotify.recent.cursor', Math.max(...items.map(i => Date.parse(i.played_at))))
    return { fetched: items.length, ...r }
  },
})

export const spotifySnapshot = defineJob({
  name: 'spotify-snapshot',
  cron: '30 3 * * *',
  async run({ db, fetch, now }) {
    const client = await connectedClient(db, fetch, now)
    if (!client) return { skipped: 'not-connected' }
    return takeLibrarySnapshot(db, client, localDate(now()))
  },
})
