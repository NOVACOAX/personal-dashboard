import type { Db } from '../../db/client'
import { listEvents, replaceWindow } from '../../events/store'
import { defineJob } from '../../jobs/runner'
import { defaultPlaces, type loadPlaces } from './places'
import { computeStays } from './stays'
import { type TrailPoint, mergeTrail } from './trail'

const DAY = 86_400_000

export async function trailBetween(db: Db, from: Date, to: Date): Promise<TrailPoint[]> {
  const rows = await listEvents(db, { from, to, sources: ['owntracks'] })
  return mergeTrail(rows.filter(r => r.kind === 'location').map(r => ({
    device: r.device ?? 'unknown',
    at: r.startAt,
    lat: Number(r.data.lat),
    lon: Number(r.data.lon),
    acc: r.data.acc === null || r.data.acc === undefined ? null : Number(r.data.acc),
  })))
}

/** Recompute the last two days' stays from the merged trail, and name each after the nearest town. */
export function makeOwntracksStays(opts: { places?: ReturnType<typeof loadPlaces> } = {}) {
  return defineJob({
    name: 'owntracks-stays',
    cron: '7 * * * *',
    async run({ db, now }) {
      const to = now()
      const from = new Date(to.getTime() - 2 * DAY)
      const trail = await trailBetween(db, from, to)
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
