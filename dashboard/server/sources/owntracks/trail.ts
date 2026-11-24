/** `vel` is the speed the phone reported with the fix, in km/h (OwnTracks' `vel`), when it sent one. */
export type TrailPoint = { device: string; at: Date; lat: number; lon: number; acc: number | null; vel?: number | null }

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

/**
 * A stay draws as one dot: every point from its start to its end becomes one point at the stay's centre, timed at
 * its first point. A phone lying at home for hours still jumps 40–150 m now and then; inside a stay that is never
 * travel. Points outside stays are unchanged and stay in time order.
 */
export function collapseStays(points: TrailPoint[], stays: { start: Date; end: Date; lat: number; lon: number }[]): TrailPoint[] {
  if (!stays.length) return points
  const sorted = [...stays].sort((a, b) => a.start.getTime() - b.start.getTime())
  const done = new Set<number>()
  const out: TrailPoint[] = []
  for (const p of points) {
    const t = p.at.getTime()
    const i = sorted.findIndex(s => s.start.getTime() <= t && t <= s.end.getTime())
    if (i < 0) {
      out.push(p)
      continue
    }
    if (done.has(i)) continue
    done.add(i)
    out.push({ device: p.device, at: p.at, lat: sorted[i]!.lat, lon: sorted[i]!.lon, acc: null })
  }
  return out
}

const MAX_ACC_M = 100 // a cell-tower or Wi-Fi guess, not a GPS fix
const MAX_SPEED_MS = 70 // ~250 km/h: faster than that, the fix is wrong
const STEP_M = 40 // closer than this to the last kept point is the phone wobbling, not you moving
const EXCURSION_M = 150
const EXCURSION_MS = 10 * 60_000

const dist = (a: TrailPoint, b: TrailPoint) => {
  const r = (d: number) => (d * Math.PI) / 180
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)))
}

/**
 * The trail as it should be drawn and measured. A phone lying still reports a new position every few
 * seconds, wandering 10–20 m and now and then jumping 100 m while claiming 4 m accuracy (seen
 * 2026-11-19: 9,700 Android fixes in a day at home). Drawn as is, that is a scribble and kilometres of
 * "distance". So:
 * - rough fixes (accuracy worse than 100 m) and impossible jumps (over ~250 km/h) are dropped;
 * - a point is kept only once you are 40 m from the last kept one;
 * - a short excursion that comes straight back (under 150 m away, back within 10 minutes) is a glitch and
 *   is removed. A real walk to the neighbour and back in that time is lost too; that is the trade.
 * Stays are still found from the full trail (`computeStays`), which copes with the wobble on its own.
 */
export function cleanTrail(points: TrailPoint[]): TrailPoint[] {
  const kept: TrailPoint[] = []
  for (const p of points) {
    if (p.acc !== null && p.acc > MAX_ACC_M) continue
    const last = kept[kept.length - 1]
    if (!last) {
      kept.push(p)
      continue
    }
    const d = dist(last, p)
    const sec = (p.at.getTime() - last.at.getTime()) / 1000
    if (d > 500 && d / Math.max(sec, 1) > MAX_SPEED_MS) continue
    if (d < STEP_M) continue
    kept.push(p)
  }

  // Out-and-back glitches: from point i, the trail leaves and comes back within STEP_M of it soon after.
  for (let i = 0; i < kept.length - 2; i++) {
    for (let j = i + 2; j < kept.length; j++) {
      if (kept[j]!.at.getTime() - kept[i + 1]!.at.getTime() > EXCURSION_MS) break
      if (dist(kept[i]!, kept[j - 1]!) > EXCURSION_M) break
      if (dist(kept[i]!, kept[j]!) < STEP_M) {
        kept.splice(i + 1, j - i)
        i--
        break
      }
    }
  }
  return kept
}
