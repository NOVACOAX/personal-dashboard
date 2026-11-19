import { sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { youtubeVideo } from '../../db/schema'
import { defineJob } from '../../jobs/runner'
import { queryRows } from '../../lib/sql'
import { getSetting } from '../../settings/store'

const BATCH = 50
const MAX_CALLS = 20
const RETRY_MISSING_MS = 7 * 86_400_000
const TIMEOUT_MS = 15_000
const API = 'https://www.googleapis.com/youtube/v3/videos'

/** Seconds in an ISO 8601 duration such as `PT3M5S` or `P1DT2H`; null when unreadable. */
export function parseIsoDuration(s: string): number | null {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(s)
  if (!m || s === 'P' || s.endsWith('T')) return null
  const [, d, h, min, sec] = m
  return Number(d ?? 0) * 86_400 + Number(h ?? 0) * 3_600 + Number(min ?? 0) * 60 + Math.round(Number(sec ?? 0))
}

export class YoutubeApiError extends Error {
  constructor(public status: number) {
    super(`youtube: HTTP ${status}`)
  }
}

type VideoItem = { id: string; contentDetails?: { duration?: string }; snippet?: { title?: string; channelTitle?: string } }

export async function listVideos(apiKey: string, ids: string[], fetchFn: typeof fetch): Promise<VideoItem[]> {
  const q = new URLSearchParams({ part: 'contentDetails,snippet', id: ids.join(','), key: apiKey, maxResults: String(BATCH) })
  const res = await fetchFn(`${API}?${q}`, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new YoutubeApiError(res.status)
  const body = await res.json() as { items?: VideoItem[] }
  return body.items ?? []
}

/** Sets each length-less play's end to its start plus the song's length. */
async function fillEnds(db: Db): Promise<void> {
  await db.execute(sql`
    update event e set end_at = e.start_at + make_interval(secs => v.duration_sec), updated_at = now()
    from youtube_video v
    where e.source = 'youtube' and e.kind = 'play' and e.end_at is null
      and v.id = e.data->>'videoId' and v.duration_sec is not null`)
}

/**
 * Looks up the length of each YouTube Music video once (`videos.list`, 50 ids a call, at most 20 calls a run).
 * A video that is deleted or private is remembered as missing and asked about again after a week.
 */
export const youtubeLengths = defineJob({
  name: 'youtube-lengths',
  cron: '50 * * * *',
  async run({ db, fetch, now }) {
    const apiKey = await getSetting<string>(db, 'youtube.apiKey')
    if (!apiKey) return { skipped: 'no-api-key' }
    const retryBefore = new Date(now().getTime() - RETRY_MISSING_MS).toISOString()
    const rows = await queryRows<{ id: string }>(db, sql`
      select distinct e.data->>'videoId' as id from event e
      left join youtube_video v on v.id = e.data->>'videoId'
      where e.source = 'youtube' and e.kind = 'play' and e.data->>'videoId' is not null
        and (v.id is null or (v.missing and v.checked_at < ${retryBefore}))
      order by 1
      limit ${BATCH * MAX_CALLS}`)
    const ids = rows.map(r => r.id)

    let found = 0
    let missing = 0
    for (let i = 0; i < ids.length; i += BATCH) {
      const batch = ids.slice(i, i + BATCH)
      const items = new Map((await listVideos(apiKey, batch, fetch)).map(v => [v.id, v]))
      const checkedAt = now()
      const values = batch.map((id) => {
        const v = items.get(id)
        const durationSec = v?.contentDetails?.duration ? parseIsoDuration(v.contentDetails.duration) : null
        if (v) found++
        else missing++
        return { id, title: v?.snippet?.title ?? null, channel: v?.snippet?.channelTitle ?? null, durationSec, checkedAt, missing: !v }
      })
      await db.insert(youtubeVideo).values(values).onConflictDoUpdate({
        target: youtubeVideo.id,
        set: { title: sql`excluded.title`, channel: sql`excluded.channel`, durationSec: sql`excluded.duration_sec`, checkedAt: sql`excluded.checked_at`, missing: sql`excluded.missing` },
      })
    }
    if (found) await fillEnds(db)
    return { looked: ids.length, found, missing }
  },
})
