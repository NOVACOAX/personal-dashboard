import { sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { type NewEvent, upsertEvents } from '../../events/store'
import { defineJob } from '../../jobs/runner'
import { queryRows } from '../../lib/sql'
import { getSetting, setSetting } from '../../settings/store'

export const MUSIC_CATEGORY = '10'
/** A video whose length is unknown counts until the next entry, at most this long. */
const NO_LENGTH_CAP_SEC = 600
const CURSOR_KEY = 'youtube.deriveCursor'
const DAY_MS = 86_400_000
const BATCH = 5000

type Entry = { video_id: string; at: Date | string; title: string | null; channel: string | null; header: string | null }
type Video = { id: string; duration_sec: number | null; category_id: string | null; missing: boolean }
export type DeriveResult = { music: number; watch: number; live: number; waiting: number }

const asDate = (v: Date | string) => (v instanceof Date ? v : new Date(v))

/** How long an entry counts: its length or until the next entry, whichever comes first (no length: the next entry, ≤ 10 min). */
export function entrySeconds(lengthSec: number | null, gapSec: number | null): number {
  if (lengthSec !== null && lengthSec > 0) return gapSec === null ? lengthSec : Math.min(lengthSec, gapSec)
  return gapSec === null ? NO_LENGTH_CAP_SEC : Math.min(NO_LENGTH_CAP_SEC, gapSec)
}

/**
 * Turns Takeout history entries into events (spec "YouTube Takeout also counts music videos and mixes"):
 * - music (a "YouTube Music" entry, or category 10): a `youtube/play`, with the id the old importer used;
 * - anything else with a known category, or gone from YouTube: a `youtube/watch` (origin takeout, the user's);
 * - category still being looked up: skipped and counted as waiting, picked up by a later run.
 * Idempotent (upserts by external id; never deletes). The first run reads the whole history; later runs read from
 * a day before the cursor, plus the entry before that, so the "next entry" cap stays right.
 */
export async function deriveFromHistory(db: Db, now: Date): Promise<DeriveResult> {
  const cursor = await getSetting<string>(db, CURSOR_KEY)
  const since = cursor ? new Date(Date.parse(cursor) - DAY_MS) : new Date(0)
  const entries = await queryRows<Entry>(db, sql`
    (select video_id, at, title, channel, header from youtube_history where at < ${since.toISOString()} order by at desc limit 1)
    union all
    (select video_id, at, title, channel, header from youtube_history where at >= ${since.toISOString()} and at <= ${now.toISOString()})
    order by at`)
  const ids = [...new Set(entries.map(e => e.video_id))]
  const videos = new Map<string, Video>()
  for (let i = 0; i < ids.length; i += BATCH) {
    const part = ids.slice(i, i + BATCH)
    for (const v of await queryRows<Video>(db, sql`select id, duration_sec, category_id, missing from youtube_video where id in (${sql.join(part.map(x => sql`${x}`), sql`, `)})`)) videos.set(v.id, v)
  }

  const out: NewEvent[] = []
  const result: DeriveResult = { music: 0, watch: 0, live: 0, waiting: 0 }
  let firstWaiting: Date | null = null
  entries.forEach((e, i) => {
    const at = asDate(e.at)
    const next = entries[i + 1]
    const gap = next ? (asDate(next.at).getTime() - at.getTime()) / 1000 : null
    const v = videos.get(e.video_id)
    const music = e.header === 'YouTube Music' || v?.category_id === MUSIC_CATEGORY
    if (!music && (!v || (!v.missing && v.category_id === null))) {
      result.waiting++
      firstWaiting ??= at
      return
    }
    const sec = entrySeconds(v && !v.missing ? v.duration_sec : null, gap)
    const end = new Date(at.getTime() + sec * 1000)
    const iso = at.toISOString()
    if (music) {
      out.push({ source: 'youtube', kind: 'play', startAt: at, endAt: end, externalId: `${e.video_id}:${iso}`, data: { videoId: e.video_id, title: e.title, channel: e.channel } })
      result.music++
    } else {
      out.push({
        source: 'youtube', kind: 'watch', startAt: at, endAt: end, externalId: `takeout:${e.video_id}:${iso}`,
        data: { videoId: e.video_id, title: e.title, channel: e.channel, device: 'other', origin: 'takeout', owner: 'mine', seconds: sec },
      })
      result.watch++
    }
  })
  for (let i = 0; i < out.length; i += BATCH) await upsertEvents(db, out.slice(i, i + BATCH))

  // The cursor never passes an entry still waiting for its category.
  const last = entries.at(-1)
  const next = firstWaiting ?? (last ? asDate(last.at) : null)
  if (next && (!cursor || next.getTime() !== Date.parse(cursor))) await setSetting(db, CURSOR_KEY, (next as Date).toISOString())
  return result
}

/** Hourly, after `youtube-lengths` (:50): new categories turn waiting entries into plays or watches. */
export const youtubeDerive = defineJob({
  name: 'youtube-derive',
  cron: '55 * * * *',
  async run({ db, now }) {
    return deriveFromHistory(db, now())
  },
})

/**
 * Once, on boot after this ships: the stored Takeout files read again into `youtube_history` (they were imported
 * when only YouTube Music entries were kept), then derived. Guarded by `youtube.rereadDone`.
 */
export const youtubeReread = defineJob({
  name: 'youtube-reread',
  cron: '0 5 1 1 *',
  runOnBoot: true,
  async run({ db, now }) {
    if (await getSetting<string>(db, 'youtube.rereadDone')) return { skipped: 'done' }
    const { rereadStoredTakeouts } = await import('./importTakeout')
    const r = await rereadStoredTakeouts(db)
    await setSetting(db, 'youtube.rereadDone', now().toISOString())
    return { ...r, derived: await deriveFromHistory(db, now()) }
  },
})
