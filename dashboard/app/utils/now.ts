import type { NowItem } from '~~/shared/types/now'

/** Where a playing item is now: sampled position plus the time since, capped at its length. Paused or live TV: as sampled. */
export function nowProgress(item: NowItem, nowMs: number): number {
  if (!item.isPlaying || item.durationMs === null) return item.progressMs
  const since = Math.max(0, nowMs - Date.parse(item.sampledAt))
  return Math.min(item.durationMs, item.progressMs + since)
}

/** Each minute while the tab is visible; nothing while hidden. */
export function pollPlan(visible: boolean, lastFetchMs: number | null, nowMs: number, everyMs = 60_000): 'fetch' | 'wait' | 'idle' {
  if (!visible) return 'idle'
  return lastFetchMs === null || nowMs - lastFetchMs >= everyMs ? 'fetch' : 'wait'
}

/** 65 000 ms → '1:05'; over an hour '1:35:12'. */
export function fmtElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const mm = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`
}

const SOURCE_NAMES = { spotify: 'Spotify', jellyfin: 'Jellyfin', youtube: 'YouTube' } satisfies Record<NowItem['source'], string>

/** "on Living Room TV · Jellyfin" */
export function nowMeta(item: NowItem): string {
  const source = SOURCE_NAMES[item.source]
  return item.device ? `on ${item.device} · ${source}` : source
}
