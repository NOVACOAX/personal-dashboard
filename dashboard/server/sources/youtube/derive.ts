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
type Live = { id: number; start_at: Date | string; data: Record<string, unknown> }
const MATCH_MS = 30 * 60_000

/** Titles compared for a TV span (it has no video id): case, accents and punctuation folded. */
export const foldTitle = (t: unknown) => (typeof t === 'string' ? t : '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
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

  // Live plays (the Mac's extension, the TV) around these entries: a Takeout entry they recorded counts once, as the live one.
  const live = entries.length ? await queryRows<Live>(db, sql`
    select id, start_at, data from event
    where source = 'youtube' and kind = 'watch' and data->>'origin' in ('extension', 'tv')
      and start_at >= ${new Date(asDate(entries[0]!.at).getTime() - MATCH_MS).toISOString()}
      and start_at <= ${new Date(asDate(entries.at(-1)!.at).getTime() + MATCH_MS).toISOString()}
    order by start_at`) : []
  const used = new Set<number>()
  const liveTwin = (e: Entry, at: Date): Live | null => {
    const t = foldTitle(e.title)
    let best: Live | null = null
    for (const l of live) {
      if (used.has(l.id)) continue
      const d = Math.abs(asDate(l.start_at).getTime() - at.getTime())
      if (d > MATCH_MS) continue
      const same = l.data.origin === 'tv' ? !!t && foldTitle(l.data.title) === t : l.data.videoId === e.video_id
      if (same && (!best || d < Math.abs(asDate(best.start_at).getTime() - at.getTime()))) best = l
    }
    return best
  }

  const out: NewEvent[] = []
  const result: DeriveResult = { music: 0, watch: 0, live: 0, waiting: 0 }
  let firstWaiting: Date | null = null
  for (const [i, e] of entries.entries()) {
    const at = asDate(e.at)
    const next = entries[i + 1]
    const gap = next ? (asDate(next.at).getTime() - at.getTime()) / 1000 : null
    const v = videos.get(e.video_id)
    const music = e.header === 'YouTube Music' || v?.category_id === MUSIC_CATEGORY
    const twin = liveTwin(e, at)
    if (twin) {
      used.add(twin.id)
      result.live++
      const patch = { videoId: twin.data.videoId ?? e.video_id, owner: 'mine', matched: 'takeout', ...(music ? { music: true } : {}) }
      await db.execute(sql`update event set data = data || ${JSON.stringify(patch)}::jsonb, updated_at = now() where id = ${twin.id}`)
      // An earlier run may have counted this entry from Takeout before the live one arrived.
      await db.execute(sql`delete from event where source = 'youtube' and kind = 'watch' and external_id = ${`takeout:${e.video_id}:${at.toISOString()}`}`)
      continue
    }
    if (!music && (!v || (!v.missing && v.category_id === null))) {
      result.waiting++
      firstWaiting ??= at
      continue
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
  }
  for (let i = 0; i < out.length; i += BATCH) await upsertEvents(db, out.slice(i, i + BATCH))
  // Every live watch of a category-10 video is music, matched or not (Music reads them).
  await db.execute(sql`
    update event e set data = e.data || '{"music": true}'::jsonb, updated_at = now()
    from youtube_video v
    where e.source = 'youtube' and e.kind = 'watch' and e.data->>'origin' in ('extension', 'tv')
      and v.id = e.data->>'videoId' and v.category_id = ${MUSIC_CATEGORY} and coalesce(e.data->>'music', '') <> 'true'`)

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
