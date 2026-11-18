import { fmtDistance, haversineM, phoneFreeMinutes, songsDuring, trailDistanceM, whileHere } from '../../app/utils/timelineSelect'
import type { DayView, Lane, PhotoCluster } from '../../shared/types/insights'

const lane = (key: Lane['key'], blocks: { start: string; end: string; label: string }[]): Lane => ({ key, label: key, minutes: 0, count: blocks.length, blocks: blocks.map(b => ({ ...b, refs: [] })), pins: [] })
const day = (lanes: Lane[]): DayView => ({ date: '2026-11-18', lanes, stays: [], feed: [], photos: { clusters: [], unplaced: [] } })
const cluster = (start: string, end: string): PhotoCluster => ({ lat: -1.2, lon: 36.8, start, end, photoIds: ['a'], people: [], stayId: null, place: null })

// 0.01 degrees of latitude is about 1.11 km
const at = (min: number, lat: number) => ({ at: new Date(Date.parse('2026-11-18T08:00:00Z') + min * 60_000).toISOString(), lat, lon: 36.8 })

test('haversine: one hundredth of a degree of latitude is about 1.1 km', () => {
  expect(haversineM(-1.2, 36.8, -1.21, 36.8)).toBeGreaterThan(1100)
  expect(haversineM(-1.2, 36.8, -1.21, 36.8)).toBeLessThan(1120)
  expect(haversineM(-1.2, 36.8, -1.2, 36.8)).toBe(0)
})

test('trail distance counts only the points inside the window, in time order', () => {
  const trail = [at(0, -1.2), at(10, -1.21), at(20, -1.22), at(30, -1.23)]
  const m = trailDistanceM(trail, at(10, 0).at, at(20, 0).at)!
  expect(m).toBeGreaterThan(1100)
  expect(m).toBeLessThan(1120)
  // handed over out of order, same answer
  expect(trailDistanceM([...trail].reverse(), at(10, 0).at, at(20, 0).at)).toBeCloseTo(m, 6)
})

test('trail distance is null when there is nothing to measure, never 0', () => {
  expect(trailDistanceM([], at(0, 0).at, at(20, 0).at)).toBeNull()
  expect(trailDistanceM([at(5, -1.2)], at(0, 0).at, at(20, 0).at)).toBeNull()
})

test('fmtDistance switches from metres to kilometres', () => {
  expect(fmtDistance(850.4)).toBe('850 m')
  expect(fmtDistance(6240)).toBe('6.2 km')
})

test('songs: "N songs" blocks that overlap the window add up, other labels count one', () => {
  const view = day([lane('music', [
    { start: '2026-11-18T08:00:00Z', end: '2026-11-18T08:30:00Z', label: '14 songs' },
    { start: '2026-11-18T08:50:00Z', end: '2026-11-18T09:10:00Z', label: '1 song' },
    { start: '2026-11-18T12:00:00Z', end: '2026-11-18T12:30:00Z', label: '9 songs' },
    { start: '2026-11-18T08:40:00Z', end: '2026-11-18T08:45:00Z', label: 'Some track' },
  ])])
  expect(songsDuring(view, '2026-11-18T08:20:00Z', '2026-11-18T09:00:00Z')).toBe(14 + 1 + 1)
  expect(songsDuring(day([]), '2026-11-18T08:20:00Z', '2026-11-18T09:00:00Z')).toBe(0)
})

test('minutes without phone screen time: the window minus the iPhone blocks inside it', () => {
  const view = day([lane('iphone', [
    { start: '2026-11-18T07:50:00Z', end: '2026-11-18T08:10:00Z', label: 'Maps' }, // 10 min inside
    { start: '2026-11-18T08:40:00Z', end: '2026-11-18T08:50:00Z', label: 'Mail' }, // 10 min inside
  ])])
  expect(phoneFreeMinutes(view, '2026-11-18T08:00:00Z', '2026-11-18T09:00:00Z')).toBe(40)
  expect(phoneFreeMinutes(day([]), '2026-11-18T08:00:00Z', '2026-11-18T09:00:00Z')).toBe(60)
})

test('whileHere bundles the three, and says nothing for a window under a minute', () => {
  const view = day([])
  const w = whileHere(view, [at(0, -1.2), at(30, -1.21)], cluster(at(0, 0).at, at(30, 0).at))!
  expect(w.songs).toBe(0)
  expect(w.phoneFreeMin).toBe(30)
  expect(w.distanceM).toBeGreaterThan(1100)
  expect(whileHere(view, [], cluster(at(0, 0).at, at(0, 0).at))).toBeNull()
})
