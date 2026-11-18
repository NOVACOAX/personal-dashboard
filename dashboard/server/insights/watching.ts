import type { Db } from '../db/client'
import { listEvents } from '../events/store'
import type { TodayView } from '../../shared/types/insights'

const DAY_MS = 86_400_000
const WINDOW_DAYS = 7
const FINISHED = 0.9
const MAX_ITEMS = 3

type Continue = TodayView['watching'][number]

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/**
 * Unfinished things to pick up again: the latest watch per series (episodes) or per item (films)
 * in the 7 days up to `until`, kept when less than 90% of the runtime was watched. Newest first.
 */
export async function continueWatching(db: Db, until: Date): Promise<Continue[]> {
  const events = await listEvents(db, { from: new Date(until.getTime() - WINDOW_DAYS * DAY_MS), to: until, sources: ['jellyfin'] })
  // Oldest first, so the last write per key is the latest watch.
  const latest = new Map<string, (typeof events)[number]>()
  for (const e of events) {
    const d = e.data as Record<string, unknown>
    if (e.kind !== 'watch' || d.itemType === 'Audio') continue
    latest.set(str(d.series) ? `series:${d.series}` : `item:${str(d.itemId) ?? e.externalId}`, e)
  }

  const items: (Continue & { at: number })[] = []
  for (const e of latest.values()) {
    const d = e.data as Record<string, unknown>
    const runtimeSec = num(d.runtimeSec)
    const watchedSec = num(d.durationSec)
    if (!runtimeSec || watchedSec === null) continue
    const progress = watchedSec / runtimeSec
    if (progress >= FINISHED) continue
    const series = str(d.series)
    const itemId = str(d.itemId) ?? e.externalId
    const base = { itemId, progress: Math.round(progress * 100) / 100, at: e.startAt.getTime() }
    if (series) {
      const parts = [num(d.season) !== null ? `S${d.season}` : null, num(d.episode) !== null ? `E${d.episode}` : null, str(d.name)]
      items.push({ ...base, title: series, sub: parts.filter(Boolean).join(' · '), kind: 'episode' })
    } else {
      items.push({ ...base, title: str(d.name) ?? 'Unknown', sub: `${Math.max(0, Math.round((runtimeSec - watchedSec) / 60))} m left`, kind: 'film' })
    }
  }
  return items.sort((a, b) => b.at - a.at).slice(0, MAX_ITEMS).map(({ at, ...rest }) => rest)
}
