export type TrailPoint = { at: string; lat: number; lon: number }
export type TrailFeature = {
  type: 'Feature'
  properties: { color?: string }
  geometry: { type: 'LineString'; coordinates: [number, number][] }
}

// Hours are Nairobi time, like every other clock time in the dashboard.
const hourFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', hour: '2-digit', hourCycle: 'h23' })

export const TRAIL_PERIODS = [
  { label: 'Morning', color: '#7ab8ff' }, // before 11:00
  { label: 'Midday', color: '#c6d35c' }, // 11:00 to 14:00
  { label: 'Afternoon', color: '#ffb35c' }, // 14:00 to 18:00
  { label: 'Evening', color: '#ff7d8a' }, // 18:00 on
] as const

/** Colour for a trail segment from the Nairobi hour it starts in. */
export function trailColor(startIso: string): string {
  const h = Number(hourFmt.format(new Date(startIso)))
  if (h < 11) return TRAIL_PERIODS[0].color
  if (h < 14) return TRAIL_PERIODS[1].color
  if (h < 18) return TRAIL_PERIODS[2].color
  return TRAIL_PERIODS[3].color
}

/**
 * GeoJSON lines for the trail. Plain: one line. By time: consecutive segments of the same colour are joined,
 * so a day is a handful of features, not one per minute.
 */
export function trailFeatures(points: TrailPoint[], byTime: boolean): TrailFeature[] {
  if (points.length < 2) return []
  const coord = (p: TrailPoint): [number, number] => [p.lon, p.lat]
  if (!byTime) return [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points.map(coord) } }]

  const out: TrailFeature[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const color = trailColor(points[i]!.at)
    const last = out[out.length - 1]
    if (last?.properties.color === color) last.geometry.coordinates.push(coord(points[i + 1]!))
    else out.push({ type: 'Feature', properties: { color }, geometry: { type: 'LineString', coordinates: [coord(points[i]!), coord(points[i + 1]!)] } })
  }
  return out
}

export type StayFeature = {
  type: 'Feature'
  properties: { id: number; name: string; color?: string }
  geometry: { type: 'Point'; coordinates: [number, number] }
}

/** GeoJSON points for places. By time (one day): each visit coloured by when it began, matching the trail. */
export function stayFeatures(stays: { id: number; name: string; start: string; lat: number; lon: number }[], byTime: boolean): StayFeature[] {
  return stays.map(s => ({
    type: 'Feature',
    properties: { id: s.id, name: s.name, ...(byTime ? { color: trailColor(s.start) } : {}) },
    geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
  }))
}
