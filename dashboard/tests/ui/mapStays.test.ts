import { stayFeatures, TRAIL_PERIODS } from '../../app/utils/mapTrail'

const stay = (id: number, start: string, name = 'Sifa Apartments') => ({ id, name, start, lat: -1.3, lon: 36.7 })

test('by time, each visit is coloured by the time of day it began (Nairobi), like the trail', () => {
  const f = stayFeatures([stay(1, '2026-11-20T05:29:00Z'), stay(2, '2026-11-20T09:26:00Z'), stay(3, '2026-11-20T11:32:00Z'), stay(4, '2026-11-20T18:00:00Z')], true)
  // 08:29 morning, 12:26 midday, 14:32 afternoon, 21:00 evening (+03:00)
  expect(f.map(x => x.properties.color)).toEqual(TRAIL_PERIODS.map(p => p.color))
  expect(f[0]).toEqual({ type: 'Feature', properties: { id: 1, name: 'Sifa Apartments', color: TRAIL_PERIODS[0].color }, geometry: { type: 'Point', coordinates: [36.7, -1.3] } })
})

test('not by time (a range of days): no colour, so the dots take the place colour', () => {
  expect(stayFeatures([stay(1, '2026-11-20T05:29:00Z')], false)[0]!.properties).toEqual({ id: 1, name: 'Sifa Apartments' })
})
