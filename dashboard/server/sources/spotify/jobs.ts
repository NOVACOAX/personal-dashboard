import type { Db } from '../../db/client'
import { defineJob } from '../../jobs/runner'
import { localDate } from '../../lib/dates'
import { getSetting, setSetting } from '../../settings/store'
import { type SpotifyStatus, getAccessToken } from './auth'
import { spotifyClient } from './client'
import { type LiveState, type SpotifyNow, advancePlayback } from './live'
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
    return takeLibrarySnapshot(db, client, localDate(now()), now())
  },
})

export const spotifyLive = defineJob({
  name: 'spotify-live',
  cron: '* * * * *',
  async run({ db, fetch, now }) {
    const client = await connectedClient(db, fetch, now)
    if (!client) return { skipped: 'not-connected' }
    const state = await getSetting<LiveState>(db, 'spotify.live')
    const sample = await client.currentlyPlaying()
    const prev = await getSetting<SpotifyNow>(db, 'spotify.now')
    const samePaused = prev?.sample && !prev.sample.isPlaying && prev.sample.uri === sample?.uri ? prev.pausedSince : null
    const pausedSince = sample && !sample.isPlaying ? samePaused ?? now().toISOString() : null
    await setSetting(db, 'spotify.now', { sample, at: now().toISOString(), pausedSince } satisfies SpotifyNow)
    const next = advancePlayback(state, sample, now().getTime())
    await setSetting(db, 'spotify.live', next.state)
    if (next.closed) await savePlays(db, [next.closed])
    await setSetting(db, 'spotify.lastLiveAt', now().toISOString())
    return { playing: Boolean(next.state), closed: next.closed ? 1 : 0 }
  },
})
