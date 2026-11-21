import { sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { localDate } from '../lib/dates'
import { queryRows } from '../lib/sql'
import { isHidden, loadHidden } from './hidden'

/** One country: its towns (most visited first, at most 8), the first and last local day seen, and how many stays or photos. */
export type CountryGroup = { country: string; cities: string[]; first: string; last: string; count: number }
export type PlacesCountries = {
  /** The first trail point (ISO), or null before any phone has sent its location. */
  trailStart: string | null
  /** From stays: the town nearest each stay (GeoNames). */
  trail: CountryGroup[]
  /** From Immich photo locations taken before the trail started (all of them when there is no trail). */
  photosBefore: CountryGroup[]
}

const MAX_CITIES = 8
const regions = new Intl.DisplayNames(['en'], { type: 'region' })

/** Stays carry GeoNames' two-letter codes, Immich carries names: both end up as the English name. */
export function countryName(raw: string): string {
  if (!/^[A-Z]{2}$/.test(raw)) return raw
  try {
    return regions.of(raw) ?? raw
  } catch {
    return raw
  }
}

type Row = { country: string; city: string | null; n: number | string; first: Date | string; last: Date | string }

function group(rows: Row[]): CountryGroup[] {
  const byCountry = new Map<string, { cities: Map<string, number>; first: number; last: number; count: number }>()
  for (const r of rows) {
    const name = countryName(r.country)
    const n = Number(r.n)
    const first = new Date(r.first).getTime()
    const last = new Date(r.last).getTime()
    const g = byCountry.get(name) ?? { cities: new Map<string, number>(), first, last, count: 0 }
    g.first = Math.min(g.first, first)
    g.last = Math.max(g.last, last)
    g.count += n
    if (r.city) g.cities.set(r.city, (g.cities.get(r.city) ?? 0) + n)
    byCountry.set(name, g)
  }
  return [...byCountry.entries()]
    .map(([country, g]) => ({
      country,
      cities: [...g.cities.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, MAX_CITIES).map(([c]) => c),
      first: localDate(new Date(g.first)),
      last: localDate(new Date(g.last)),
      count: g.count,
    }))
    .sort((a, b) => b.count - a.count || a.country.localeCompare(b.country))
}

/** Every country and town on record, all time: from the trail's stays, and from photos taken before the trail began. */
export async function placesCountries(db: Db): Promise<PlacesCountries> {
  const [start] = await queryRows<{ at: Date | string | null }>(db, sql`
    select min(start_at) as at from event where source = 'owntracks' and kind = 'location'`)
  const trailStart = start?.at ? new Date(start.at) : null

  // Grouped here rather than in SQL, so the visits the user hid can be left out.
  const [raw, hidden] = await Promise.all([queryRows<{ country: string; city: string | null; start_at: Date | string; end_at: Date | string | null; lat: number | string | null; lon: number | string | null }>(db, sql`
    select data->>'country' as country, data->>'place' as city, start_at, end_at, data->>'lat' as lat, data->>'lon' as lon
    from event
    where source = 'owntracks' and kind = 'stay' and coalesce(data->>'country', '') <> ''`), loadHidden(db)])
  const groups = new Map<string, Row>()
  for (const r of raw) {
    const start = new Date(r.start_at)
    if (isHidden(hidden, { start, end: r.end_at ? new Date(r.end_at) : start, lat: Number(r.lat), lon: Number(r.lon) })) continue
    const key = `${r.country}\u0000${r.city ?? ''}`
    const g = groups.get(key)
    if (!g) groups.set(key, { country: r.country, city: r.city, n: 1, first: start, last: start })
    else {
      g.n = Number(g.n) + 1
      if (start < new Date(g.first)) g.first = start
      if (start > new Date(g.last)) g.last = start
    }
  }
  const stays = [...groups.values()]

  const before = trailStart ? sql`and start_at < ${trailStart.toISOString()}` : sql``
  const photos = await queryRows<Row>(db, sql`
    select data->>'country' as country, nullif(data->>'city', '') as city, count(*) as n, min(start_at) as first, max(start_at) as last
    from event
    where source = 'immich' and kind in ('photo', 'video') and coalesce(data->>'country', '') <> '' ${before}
    group by 1, 2`)

  return { trailStart: trailStart?.toISOString() ?? null, trail: group(stays), photosBefore: group(photos) }
}
