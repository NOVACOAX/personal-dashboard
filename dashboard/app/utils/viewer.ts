/** The next or previous item in the viewer's set, stopping at the ends (no wrap); a stray index is pulled in first. */
export function stepIndex(index: number, delta: 1 | -1, length: number): number {
  if (length <= 0) return 0
  const clamp = (i: number) => Math.min(length - 1, Math.max(0, i))
  return clamp(clamp(index) + delta)
}

/** The set open(ids, index) shows: duplicates dropped, opening on the item that was at `index`. Null when empty. */
export function viewerSet(ids: string[], index: number): { ids: string[]; index: number } | null {
  const list = [...new Set(ids)]
  if (!list.length) return null
  const wanted = ids[Math.min(ids.length - 1, Math.max(0, index))]!
  return { ids: list, index: list.indexOf(wanted) }
}

/** 2_345_678 → "2.3 MB" (decimal units, like Immich and the Finder). */
export function fmtBytes(n: number): string {
  if (n < 1000) return `${n} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = n / 1000
  let u = 0
  while (v >= 1000 && u < units.length - 1) { v /= 1000; u++ }
  const digits = v >= 100 ? 0 : v >= 10 ? 1 : u >= 2 ? 2 : 1
  return `${Number(v.toFixed(digits))} ${units[u]}`
}

/** 65.5 → "1:06", 3725 → "1:02:05" */
export function fmtDuration(sec: number): string {
  const s = Math.round(sec)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

/** Drops the failed lookups from the viewer's info cache, so the next open asks Immich again. */
export function forgetFailures(cache: Map<string, object>): void {
  for (const [id, v] of cache) if ('error' in v) cache.delete(id)
}
