import type { Db } from '../../db/client'
import { listEvents, replaceWindow } from '../../events/store'
import { defineJob } from '../../jobs/runner'
import { defaultPlaces, type loadPlaces } from './places'
import { computeStays } from './stays'
import { type TrailPoint, cleanTrail, collapseStays, mergeTrail } from './trail'

const DAY = 86_400_000

/**
 * The merged trail in [from, to): each stay collapsed to one point, then cleaned of GPS wobble, for drawing and
 * distances. `raw` is the merged trail as it is, for stay detection.
 */
export async function trailBetween(db: Db, from: Date, to: Date, opts: { raw?: boolean } = {}): Promise<TrailPoint[]> {
  const rows = await listEvents(db, { from, to, sources: ['owntracks'] })
  const merged = mergeTrail(rows.filter(r => r.kind === 'location').map(r => ({
    device: r.device ?? 'unknown',
    at: r.startAt,
    lat: Number(r.data.lat),
    lon: Number(r.data.lon),
    acc: r.data.acc === null || r.data.acc === undefined ? null : Number(r.data.acc),
    vel: r.data.vel === null || r.data.vel === undefined ? null : Number(r.data.vel),
  })))
  if (opts.raw) return merged
  const stays = rows.filter(r => r.kind === 'stay').map(r => ({ start: r.startAt, end: r.endAt ?? to, lat: Number(r.data.lat), lon: Number(r.data.lon) }))
    .filter(s => Number.isFinite(s.lat) && Number.isFinite(s.lon))
  return cleanTrail(collapseStays(merged, stays))
}

/**
 * Recompute recent stays from the merged trail and name each after the nearest town.
 * The window is the last two days, stretched back to the start of any stored stay still running at
 * its edge, so a long stay is recomputed whole (same start, same id) instead of being cut into a
 * new truncated copy every hour.
 */
export function makeOwntracksStays(opts: { places?: ReturnType<typeof loadPlaces> } = {}) {
  return defineJob({
    name: 'owntracks-stays',
    cron: '7 * * * *',
    async run({ db, now }) {
      const to = now()
      const edge = new Date(to.getTime() - 2 * DAY)
      const atEdge = (await listEvents(db, { from: edge, to: new Date(edge.getTime() + 1), sources: ['owntracks'] }))
        .filter(e => e.kind === 'stay' && e.startAt < edge)
      const from = new Date(Math.min(edge.getTime(), ...atEdge.map(e => e.startAt.getTime())))
      const trail = await trailBetween(db, from, to, { raw: true })
      const places = opts.places ?? defaultPlaces()
      const stays = computeStays(trail).map((s) => {
        const place = places.nearest(s.lat, s.lon)
        return {
          source: 'owntracks',
          kind: 'stay',
          startAt: s.start,
          endAt: s.end,
          externalId: `stay:${s.start.toISOString()}`,
          data: { lat: s.lat, lon: s.lon, minutes: s.minutes, points: s.points, place: place?.name ?? null, country: place?.country ?? null, distanceKm: place?.distanceKm ?? null },
        }
      })
      const r = await replaceWindow(db, 'owntracks', ['stay'], from, to, stays)
      return { points: trail.length, stays: stays.length, removed: r.removed }
    },
  })
}

export const owntracksStays = makeOwntracksStays()
