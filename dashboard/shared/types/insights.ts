export type LaneKey = 'calendar' | 'coding' | 'music' | 'watching' | 'reading' | 'workout' | 'mac' | 'iphone' | 'android' | 'web' | 'photos' | 'journal' | 'weighin'
export type EventRef = { source: string; id: number }
export type Block = { start: string; end: string; label: string; detail?: string; doom?: boolean; refs: EventRef[] }
/** `detail`: a line under the label (a journal entry's mood); `book`: a journal entry the dashboard made from a book. */
export type Pin = { at: string; label: string; detail?: string; book?: boolean; refs: EventRef[] }
export type Lane = { key: LaneKey; label: string; minutes: number; count: number; blocks: Block[]; pins: Pin[] }
export type StayView = { id: number; start: string; end: string; minutes: number; lat: number; lon: number; name: string; placeId: number | null; isHome: boolean; running: boolean }
export type FeedItem = { at: string; lane: LaneKey | 'place'; title: string; sub: string; minutes: number | null; photoIds?: string[]; personIds?: string[]; refs: EventRef[] }
export type PhotoCluster = { lat: number; lon: number; start: string; end: string; photoIds: string[]; people: { id: string; count: number }[]; stayId: number | null; place: string | null }
export type DayView = { date: string; lanes: Lane[]; stays: StayView[]; feed: FeedItem[]; photos: { clusters: PhotoCluster[]; unplaced: string[]; videos: Record<string, number> } }

/** `count`: a tile measured in things, not minutes (steps); then `minutes` is null and `avg30` is in the same unit. */
export type Tile = { key: 'coding' | 'music' | 'screen' | 'doom' | 'watching' | 'steps'; minutes: number | null; count?: number | null; avg30: number | null; better: 'more' | 'less' | 'neutral'; note: string }
export type TodayView = {
  date: string
  tiles: Tile[]
  coding: { projects: { name: string; minutes: number }[]; aiLines: number; humanLines: number; aiCost: number }
  screen: { apps: { name: string; device: 'Mac' | 'iPhone' | 'Android' | 'Chrome on Mac' | 'TV'; minutes: number; doom: boolean }[]; doom: { appMinutes: number; webMinutes: number; limitMin: number } }
  music: { songs: number; genres: { name: string; minutes: number }[]; artists: { id: string; name: string; image: string | null }[] }
  calendar: {
    start: string; end: string | null; title: string; location: string | null; done: boolean
    /** For "Quiet during this" (stage 3 reminders): the event's id, its series, its mark, and whether it counts at all. */
    externalId: string; seriesId: string | null; quiet: boolean; quietScope: 'event' | 'series' | null; counts: boolean
  }[]
  body: { lastWeighIn: { at: string; weight: number; unit: string; change: number | null } | null; lastWorkout: { at: string; name: string | null; minutes: number | null; volume: number } | null }
  watching: { itemId: string; title: string; sub: string; progress: number; kind: 'episode' | 'film' }[]
  /** Steps in each local hour 0–23, counted once across phones (the Mac's Steps widget). */
  steps: { byHour: number[] }
}

/** Minutes per lane with a duration, plus doom-scrolling. Keys with no time are left out. */
export type RangeMinutes = Partial<Record<LaneKey | 'doom', number>>
export type RangeStripKey = 'coding' | 'music' | 'watching' | 'doom' | 'home' | 'away'
export type RangeDay = {
  date: string
  minutes: RangeMinutes
  /** [startMinute, endMinute] pairs of the local day, merged at 10-minute resolution. */
  strips: Partial<Record<RangeStripKey, [number, number][]>>
  mainPlace: string | null
  photoId: string | null
  photoCount: number
  recordedMinutes: number
}
export type RangeView = {
  from: string
  to: string
  days: RangeDay[]
  totals: RangeMinutes
  previous: RangeMinutes
  places: { name: string; minutes: number; days: number; lat: number; lon: number; isHome: boolean }[]
  people: { id: string; count: number }[]
  photoIds: string[]
  /** Which of photoIds are videos → length in seconds (0 when unknown). */
  videos: Record<string, number>
}
