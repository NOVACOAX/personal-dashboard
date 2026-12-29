import type { EventRow } from '../events/store'
import type { LaneKey } from '../../shared/types/insights'
import { watchKind } from './watchKind'

export const LANE_ORDER: LaneKey[] = ['calendar', 'coding', 'music', 'watching', 'reading', 'workout', 'mac', 'iphone', 'android', 'web', 'photos', 'journal', 'weighin']

export const LANE_LABELS: Record<LaneKey, string> = {
  calendar: 'Calendar',
  coding: 'Coding',
  music: 'Music',
  watching: 'Watching',
  reading: 'Reading',
  workout: 'Workouts',
  mac: 'Mac',
  iphone: 'iPhone',
  android: 'Android',
  web: 'Websites',
  photos: 'Photos',
  journal: 'Journal',
  weighin: 'Weigh-in',
}

/** Lanes with no duration: they show pins, never blocks. */
export const PIN_LANES: ReadonlySet<LaneKey> = new Set<LaneKey>(['photos', 'journal', 'weighin'])

/** Which timeline lane an event belongs to. Stays (owntracks) have their own row, so they are null. */
export function laneOf(e: EventRow): LaneKey | null {
  const data = e.data as Record<string, unknown>
  switch (`${e.source}/${e.kind}`) {
    // The calendar sync stores source 'calendar'; 'google' is accepted too.
    case 'calendar/calendar':
    case 'google/calendar': return 'calendar'
    case 'wakatime/coding': return 'coding'
    case 'spotify/play':
    case 'youtube/play': return 'music'
    // Watching is what watchKind says it is (film, series, Live TV, YouTube); music on either goes to Music.
    case 'jellyfin/watch': return data.itemType === 'Audio' ? 'music' : watchKind(e) ? 'watching' : null
    // TV YouTube nobody has matched to the user's account yet counts nowhere.
    case 'youtube/watch': return data.music === true ? 'music' : data.owner === 'mine' ? 'watching' : null
    case 'kavita/reading':
    // Hearth's reader: only after readingEventsCountedOnce has cut away what Kavita's own sessions cover.
    case 'hearth/reading':
    case 'book/reading': return 'reading'
    case 'opengym/workout':
    case 'health/workout': return 'workout'
    case 'opengym/weigh-in': return 'weighin'
    case 'screentime/app': return data.platform === 'macos' ? 'mac' : data.platform === 'ios' ? 'iphone' : data.platform === 'android' ? 'android' : null
    case 'web/visit': return 'web'
    case 'immich/photo':
    case 'immich/video': return 'photos'
    case 'chirp/entry': return 'journal'
    default: return null
  }
}

/**
 * Played on the TV: a Jellyfin play from a TV client (e.g. "Jellyfin Android TV"). It counts as watching (or
 * music) and also as screen time, since nothing else measures the TV. Jellyfin in a Mac browser is already
 * counted as Mac time, so it is not a TV play.
 */
export function onTv(e: EventRow): boolean {
  if (e.source !== 'jellyfin' || e.kind !== 'watch') return false
  const d = e.data as Record<string, unknown>
  return /\btv\b/i.test(`${typeof d.client === 'string' ? d.client : ''} ${typeof d.device === 'string' ? d.device : ''}`)
}

export const JELLYFIN_TV_APP = 'org.jellyfin.androidtv'

/**
 * TV screen time, as an app id: an app the TV reported over ADB (`platform: 'androidtv'`) or, before the first
 * day with ADB data (`appsFrom`), a Jellyfin play on the TV (as the Jellyfin app). From that day on, Jellyfin
 * plays are watching only: the Jellyfin app's own spans are the screen time, so nothing counts twice.
 */
export function tvAppOf(e: Pick<EventRow, 'source' | 'kind' | 'data' | 'startAt'>, appsFrom: Date | null): string | null {
  const d = e.data as Record<string, unknown>
  if (e.source === 'screentime' && e.kind === 'app') return d.platform === 'androidtv' && typeof d.bundleId === 'string' && d.bundleId ? d.bundleId : null
  if (onTv(e as EventRow) && (!appsFrom || e.startAt < appsFrom)) return JELLYFIN_TV_APP
  return null
}
