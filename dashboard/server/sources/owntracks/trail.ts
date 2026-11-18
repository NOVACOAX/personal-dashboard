export type TrailPoint = { device: string; at: Date; lat: number; lon: number; acc: number | null }

/**
 * One trail from both phones: at most one point per minute, and where both phones reported in the
 * same minute, the more accurate fix (lower `acc`) wins.
 */
export function mergeTrail(points: TrailPoint[]): TrailPoint[] {
  const byMinute = new Map<number, TrailPoint>()
  for (const p of points) {
    const minute = Math.floor(p.at.getTime() / 60_000)
    const cur = byMinute.get(minute)
    if (!cur || (p.acc ?? Infinity) < (cur.acc ?? Infinity)) byMinute.set(minute, p)
  }
  return [...byMinute.entries()].sort((a, b) => a[0] - b[0]).map(([, p]) => p)
}
