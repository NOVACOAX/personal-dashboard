import { chunkDays, customRange, groupPhotosByArea, groupUnnamedStays, parsePlacesRange, stepDay } from '../../app/utils/placesPage'
import type { StayView } from '../../shared/types/insights'

const TODAY = '2026-11-19'

test('range presets end today', () => {
  expect(parsePlacesRange({}, TODAY, null)).toEqual({ preset: '7d', from: '2026-11-13', to: TODAY })
  expect(parsePlacesRange({ range: 'today' }, TODAY, null)).toEqual({ preset: 'today', from: TODAY, to: TODAY })
  expect(parsePlacesRange({ range: '30d' }, TODAY, null)).toEqual({ preset: '30d', from: '2026-10-21', to: TODAY })
  expect(parsePlacesRange({ range: 'year' }, TODAY, null)).toEqual({ preset: 'year', from: '2026-01-01', to: TODAY })
})

test('All starts at the first trail day, and never asks for more than 400 days', () => {
  expect(parsePlacesRange({ range: 'all' }, TODAY, '2026-11-18T03:00:00.000Z')).toEqual({ preset: 'all', from: '2026-11-18', to: TODAY })
  expect(parsePlacesRange({ range: 'all' }, TODAY, null)).toEqual({ preset: 'all', from: '2025-10-16', to: TODAY })
  expect(parsePlacesRange({ range: 'all' }, TODAY, '2020-01-01T00:00:00.000Z').from).toBe('2025-10-16')
})

test('?from&to from an Enlarge button is used as given, clamped to today and to 400 days', () => {
  expect(parsePlacesRange({ from: '2026-11-14', to: '2026-11-14' }, TODAY, null)).toEqual({ preset: null, from: '2026-11-14', to: '2026-11-14' })
  expect(parsePlacesRange({ from: '2026-11-09', to: '2026-11-30' }, TODAY, null)).toEqual({ preset: null, from: '2026-11-09', to: TODAY })
  expect(parsePlacesRange({ from: '2020-01-01', to: '2026-11-19' }, TODAY, null).from).toBe('2025-10-16')
  // backwards or broken: the default
  expect(parsePlacesRange({ from: '2026-11-15', to: '2026-11-10' }, TODAY, null).preset).toBe('7d')
  expect(parsePlacesRange({ from: 'x', to: '2026-11-10' }, TODAY, null).preset).toBe('7d')
})

test('chunkDays splits a range into pieces of at most n days, in order, covering every day once', () => {
  expect(chunkDays('2026-11-01', '2026-11-05', 31)).toEqual([{ from: '2026-11-01', to: '2026-11-05' }])
  expect(chunkDays('2026-01-01', '2026-03-01', 31)).toEqual([
    { from: '2026-01-01', to: '2026-01-31' },
    { from: '2026-02-01', to: '2026-03-01' },
  ])
  expect(chunkDays('2026-11-19', '2026-11-19', 31)).toEqual([{ from: '2026-11-19', to: '2026-11-19' }])
})

const photo = (id: string, at: string, lat: number | null, lon: number | null, personIds: string[] = []) => ({ id, at, lat, lon, personIds, isVideo: false })

test('photos group by area, in time order, with people counted, and photos without coordinates are left out', () => {
  const groups = groupPhotosByArea([
    photo('b', '2026-11-18T09:10:00Z', -1.2801, 36.8201, ['p1']),
    photo('a', '2026-11-18T09:00:00Z', -1.2800, 36.8200, ['p1', 'p2']),
    photo('c', '2026-11-18T12:00:00Z', -1.3500, 36.9000),
    photo('d', '2026-11-18T12:30:00Z', null, null),
    photo('e', '2026-11-18T12:40:00Z', 0, 0), // no real GPS
  ])
  expect(groups).toHaveLength(2)
  const near = groups.find(g => g.photoIds.includes('a'))!
  expect(near.photoIds).toEqual(['a', 'b'])
  expect(near.start).toBe('2026-11-18T09:00:00Z')
  expect(near.end).toBe('2026-11-18T09:10:00Z')
  expect(near.people).toEqual([{ id: 'p1', count: 2 }, { id: 'p2', count: 1 }])
  expect(groups.flatMap(g => g.photoIds)).not.toContain('d')
  expect(groups.flatMap(g => g.photoIds)).not.toContain('e')
})

const stay = (id: number, lat: number, lon: number, minutes: number, extra: Partial<StayView> = {}): StayView => ({
  id, start: '2026-11-18T06:00:00Z', end: '2026-11-18T07:00:00Z', minutes, lat, lon, name: 'Nairobi', placeId: null, isHome: false, running: false, ...extra,
})

test('unnamed stays within 150 m become one place to name; named stays are left out', () => {
  const groups = groupUnnamedStays([
    stay(1, -1.2800, 36.8200, 30),
    stay(2, -1.2805, 36.8200, 90, { start: '2026-11-19T06:00:00Z' }), // ~55 m away
    stay(3, -1.3000, 36.8200, 20, { name: 'Kiambu' }), // ~2.2 km away
    stay(4, -1.2800, 36.8200, 600, { placeId: 7, name: 'Home', isHome: true }),
  ])
  expect(groups).toHaveLength(2)
  expect(groups[0]).toMatchObject({ town: 'Nairobi', visits: 2, minutes: 120, lastAt: '2026-11-19T06:00:00Z' })
  expect(groups[0]!.lat).toBeCloseTo(-1.28025, 4)
  expect(groups[1]).toMatchObject({ town: 'Kiambu', visits: 1, minutes: 20 })
})

test('countryLabel names a code and keeps a name', async () => {
  const { countryLabel } = await import('../../app/utils/placesPage')
  expect(countryLabel('KE')).toBe('Kenya')
  expect(countryLabel('Kenya')).toBe('Kenya')
})

describe('customRange', () => {
  const today = '2026-11-19'
  it('one day, a range, and a range picked backwards', () => {
    expect(customRange('2026-11-10', null, today)).toEqual({ from: '2026-11-10', to: '2026-11-10' })
    expect(customRange('2026-11-01', '2026-11-10', today)).toEqual({ from: '2026-11-01', to: '2026-11-10' })
    expect(customRange('2026-11-10', '2026-11-01', today)).toEqual({ from: '2026-11-01', to: '2026-11-10' })
  })
  it('never runs past today or beyond 400 days, and refuses nonsense', () => {
    expect(customRange('2026-11-15', '2026-12-25', today)).toEqual({ from: '2026-11-15', to: today })
    expect(customRange('2024-01-01', '2026-11-19', today)).toEqual({ from: '2025-10-16', to: today })
    expect(customRange('2026-02-30', null, today)).toBeNull()
    expect(customRange('', null, today)).toBeNull()
  })
  it('steps one day at a time, never past today', () => {
    expect(stepDay('2026-11-10', -1, today)).toBe('2026-11-09')
    expect(stepDay('2026-11-18', 1, today)).toBe('2026-11-19')
    expect(stepDay(today, 1, today)).toBeNull()
  })
})
