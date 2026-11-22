import type { Db } from '../../db/client'
import { upsertEvents } from '../../events/store'
import { fromLocal, toLocal } from '../../lib/dates'
import { HttpError } from '../../lib/http'
import { NOT_CONFIGURED, getSourceConfig } from '../../lib/sourceConfig'
import { defineJob } from '../../jobs/runner'
import { EXCLUDED_KEY, EXCLUDED_LIBRARIES, type ExcludedItems, forgetExcluded } from './excluded'
import { getSetting, setSetting } from '../../settings/store'
import { type JellyfinConfig, jellyfinClient } from './client'
import { normId, playedToEvents, reportingRowsToEvents } from './map'
import { type JellyfinNow, nowFromSessions } from './now'

const BATCH = 1000
/**
 * Playback Reporting writes a row when playback starts and keeps raising its PlayDuration until it stops,
 * so rows started this recently are asked for again each minute (a film read 4 minutes in was kept at
 * 226 s of 2,431). `jellyfin.reportingSeen` holds their last PlayDuration, so only rows that grew are saved.
 */
const GROWING_MS = 24 * 3600_000
type Seen = Record<string, string>

async function configured(db: Db, fetchFn: typeof fetch) {
  const cfg = await getSourceConfig<JellyfinConfig>(db, 'jellyfin')
  return cfg?.apiKey && cfg.userId ? { cfg, client: jellyfinClient(cfg, fetchFn) } : null
}

/** What the user is playing in Jellyfin, sampled each minute into `jellyfin.now` (pages read that, never Jellyfin). */
export const jellyfinNow = defineJob({
  name: 'jellyfin-now',
  cron: '* * * * *',
  async run({ db, fetch, now }) {
    const c = await configured(db, fetch)
    if (!c) return NOT_CONFIGURED
    const sessions = await c.client.sessions()
    const prev = (await getSetting<JellyfinNow>(db, 'jellyfin.now'))?.items ?? []
    const key = (i: { title: string; device: string | null }) => `${i.title}\u0000${i.device}`
    const pausedBefore = new Map(prev.filter(i => !i.isPlaying && i.pausedSince).map(i => [key(i), i.pausedSince!]))
    // Since when each item has been on (the same item on the same device as the minute before keeps its start).
    const onKey = (i: { item?: { id: string }; device: string | null }) => `${i.item?.id}\u0000${i.device}`
    const startedBefore = new Map(prev.filter(i => i.startedAt).map(i => [onKey(i), i.startedAt!]))
    const items = nowFromSessions(sessions, c.cfg.userId, now(), c.cfg.baseUrl).map(i => ({
      ...i,
      pausedSince: i.isPlaying ? null : pausedBefore.get(key(i)) ?? now().toISOString(),
      startedAt: startedBefore.get(onKey(i)) ?? now().toISOString(),
    }))
    await setSetting(db, 'jellyfin.now', { items, at: now().toISOString() } satisfies JellyfinNow)
    return { sessions: sessions.length, items: items.length }
  },
})

export const jellyfinPlays = defineJob({
  name: 'jellyfin-plays',
  cron: '* * * * *',
  async run({ db, fetch, now }) {
    const c = await configured(db, fetch)
    if (!c) return NOT_CONFIGURED
    const seen = await getSetting<Seen>(db, 'jellyfin.reportingSeen')
    // No `reportingSeen` yet: rows saved before re-reading existed have durations frozen at the first
    // read, so read them all once more.
    const cursor = seen ? (await getSetting<number>(db, 'jellyfin.reportingCursor')) ?? 0 : 0
    const since = toLocal(new Date(now().getTime() - GROWING_MS))
    let res
    try {
      res = await c.client.reportingQuery(
        `SELECT rowid, DateCreated, UserId, ItemId, ItemType, ItemName, PlaybackMethod, ClientName, DeviceName, PlayDuration `
        + `FROM PlaybackActivity WHERE rowid > ${Math.floor(cursor)} OR DateCreated >= '${since}' ORDER BY rowid LIMIT ${BATCH}`,
      )
    } catch (err) {
      if (err instanceof HttpError && err.status === 404) return { skipped: 'playback-reporting-not-installed' }
      throw err
    }
    if (!(await getSetting(db, 'jellyfin.reportingSince'))) {
      // When the plugin began recording (it may predate the dashboard), so the played-flag backfill
      // only fills the time before that and never doubles a recorded watch.
      const first = (await c.client.reportingQuery('SELECT MIN(DateCreated) AS first FROM PlaybackActivity')).results[0]?.[0]
      await setSetting(db, 'jellyfin.reportingSince', (first ? fromLocal(first) : now()).toISOString())
    }

    const all = res.results.map(r => Object.fromEntries(res.colums.map((col, i) => [col, r[i]])))
    const rows = all.filter(r => Number(r.rowid) > cursor || seen?.[r.rowid] !== r.PlayDuration)
    const nextSeen: Seen = Object.fromEntries(all.filter(r => r.DateCreated >= since).map(r => [r.rowid, r.PlayDuration]))
    if (!rows.length) {
      if (!seen) await setSetting(db, 'jellyfin.reportingSeen', nextSeen)
      return { rows: 0, saved: 0 }
    }
    const ids = [...new Set(rows.map(r => r.ItemId))]
    const items = new Map((await c.client.items(ids)).map(i => [i.Id, i]))
    const events = reportingRowsToEvents(rows, items, c.cfg.userId)
    await upsertEvents(db, events)
    await setSetting(db, 'jellyfin.reportingCursor', Math.max(cursor, ...rows.map(r => Number(r.rowid))))
    // Only after the save: a failed save leaves these rows to be read again next minute.
    await setSetting(db, 'jellyfin.reportingSeen', nextSeen)
    return { rows: rows.length, saved: events.length }
  },
})

export const jellyfinPlayedBackfill = defineJob({
  name: 'jellyfin-played-backfill',
  cron: '0 4 * * *',
  runOnBoot: true,
  async run({ db, fetch, now }) {
    if (await getSetting<boolean>(db, 'jellyfin.playedBackfillDone')) return { skipped: 'already-done' }
    const c = await configured(db, fetch)
    if (!c) return NOT_CONFIGURED
    const since = await getSetting<string>(db, 'jellyfin.reportingSince')
    const events = playedToEvents(await c.client.playedItems(c.cfg.userId), since ? new Date(since) : now())
    await upsertEvents(db, events)
    await setSetting(db, 'jellyfin.playedBackfillDone', true)
    return { saved: events.length }
  },
})

/** Daily: the item ids in Jellyfin's Trailers library, which Watching leaves out everywhere. */
export const jellyfinLibraries = defineJob({
  name: 'jellyfin-libraries',
  cron: '20 4 * * *',
  runOnBoot: true,
  async run({ db, fetch, now }) {
    const c = await configured(db, fetch)
    if (!c) return NOT_CONFIGURED
    const libs = (await c.client.libraries()).filter(l => EXCLUDED_LIBRARIES.includes(l.Name.trim().toLowerCase()))
    const ids: string[] = []
    for (const l of libs) ids.push(...(await c.client.libraryItemIds(l.ItemId)).map(normId))
    await setSetting(db, EXCLUDED_KEY, { libraries: libs.map(l => l.Name), ids: [...new Set(ids)], at: now().toISOString() } satisfies ExcludedItems)
    forgetExcluded(db)
    return { libraries: libs.map(l => l.Name), ids: ids.length }
  },
})
