import type { Db } from '../../db/client'
import { type NewEvent, upsertEvents } from '../../events/store'

type OwnTracksMessage = { _type?: string; tst?: unknown; lat?: unknown; lon?: unknown; acc?: unknown; alt?: unknown; vel?: unknown; batt?: unknown; conn?: unknown; t?: unknown }

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** One OwnTracks `location` message → a location event; anything else (or malformed) → null. */
export function locationToEvent(device: string, m: OwnTracksMessage): NewEvent | null {
  if (!m || m._type !== 'location') return null
  const tst = num(m.tst)
  const lat = num(m.lat)
  const lon = num(m.lon)
  if (tst === null || lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null
  return {
    source: 'owntracks',
    kind: 'location',
    startAt: new Date(tst * 1000),
    device,
    // A phone re-sends its queue after being offline; the id makes that harmless.
    externalId: `${device}:${tst}`,
    data: { lat, lon, acc: num(m.acc), alt: num(m.alt), vel: num(m.vel), batt: num(m.batt), conn: typeof m.conn === 'string' ? m.conn : null, trigger: typeof m.t === 'string' ? m.t : null },
  }
}

/** Store the location messages in an OwnTracks HTTP post (one message or an array). Returns how many were locations. */
export async function ingestOwnTracks(db: Db, device: string, body: unknown): Promise<number> {
  const messages = (Array.isArray(body) ? body : [body]) as OwnTracksMessage[]
  const events = messages.map(m => locationToEvent(device, m)).filter((e): e is NewEvent => e !== null)
  if (events.length) await upsertEvents(db, events)
  return events.length
}
