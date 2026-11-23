import type { DayView, FeedItem, LaneKey, PhotoCluster, StayView } from '../../shared/types/insights'
import type { LaneBlock } from './lanes'
import type { TrailPoint } from './mapTrail'

/** What the day's detail panel is showing: one thing picked on the lanes, in the feed, or on the map. */
export type Selection =
  | { kind: 'block'; lane: LaneKey; block: LaneBlock }
  | { kind: 'feed'; item: FeedItem }
  | { kind: 'stay'; stay: StayView }
  | { kind: 'cluster'; cluster: PhotoCluster }

const EARTH_M = 6_371_000
const rad = (d: number) => (d * Math.PI) / 180

/** Great-circle distance in metres. */
export function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = rad(lat2 - lat1)
  const dLon = rad(lon2 - lon1)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(a)))
}

/** Metres walked: the trail points inside [from, to], joined in time order. null when fewer than two fall inside (nothing to measure). */
export function trailDistanceM(trail: TrailPoint[], from: string, to: string): number | null {
  const a = Date.parse(from)
  const b = Date.parse(to)
  const inside = trail.filter(p => Date.parse(p.at) >= a && Date.parse(p.at) <= b).sort((x, y) => Date.parse(x.at) - Date.parse(y.at))
  if (inside.length < 2) return null
  let sum = 0
  for (let i = 1; i < inside.length; i++) sum += haversineM(inside[i - 1]!.lat, inside[i - 1]!.lon, inside[i]!.lat, inside[i]!.lon)
  return sum
}

/** '850 m' under a kilometre, else '6.2 km'. */
export const fmtDistance = (m: number): string => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`)

const overlapMs = (aFrom: number, aTo: number, bFrom: number, bTo: number) => Math.max(0, Math.min(aTo, bTo) - Math.max(aFrom, bFrom))

/** Songs in the music blocks that overlap [from, to]. A block labelled "14 songs" counts 14; any other label counts 1. */
export function songsDuring(day: DayView, from: string, to: string): number {
  const a = Date.parse(from)
  const b = Date.parse(to)
  let songs = 0
  for (const block of day.lanes.find(l => l.key === 'music')?.blocks ?? []) {
    if (Date.parse(block.start) > b || Date.parse(block.end) < a) continue
    songs += Number(/^(\d+) songs?\b/.exec(block.label)?.[1] ?? 1)
  }
  return songs
}

/** Minutes of [from, to] with no phone screen time: the window minus the phone blocks (iPhone, Android) inside it. */
export function phoneFreeMinutes(day: DayView, from: string, to: string): number {
  const a = Date.parse(from)
  const b = Date.parse(to)
  const used = day.lanes.filter(l => l.key === 'iphone' || l.key === 'android').flatMap(l => l.blocks).reduce((n, x) => n + overlapMs(a, b, Date.parse(x.start), Date.parse(x.end)), 0)
  return Math.max(0, Math.round((b - a - used) / 60_000))
}

/** The "while here" numbers for a photo cluster; null when its window is under a minute (a single moment says nothing). */
export function whileHere(day: DayView, trail: TrailPoint[], cluster: PhotoCluster): { distanceM: number | null; songs: number; phoneFreeMin: number } | null {
  if (Date.parse(cluster.end) - Date.parse(cluster.start) < 60_000) return null
  return {
    distanceM: trailDistanceM(trail, cluster.start, cluster.end),
    songs: songsDuring(day, cluster.start, cluster.end),
    phoneFreeMin: phoneFreeMinutes(day, cluster.start, cluster.end),
  }
}
