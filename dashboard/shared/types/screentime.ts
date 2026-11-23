export type Compared<T> = { value: T; previous: T }
export type ScreenDevice = 'all' | 'mac' | 'iphone' | 'android' | 'tv'
export type DeviceKey = 'mac' | 'iphone' | 'android' | 'web' | 'tv'

export type ScreenSummary = {
  tiles: {
    /** Mac + iPhone + Android + TV (websites are part of Mac time). */
    total: Compared<number>
    mac: Compared<number>
    iphone: Compared<number>
    android: Compared<number>
    doom: Compared<{ minutes: number; appMin: number; webMin: number }>
    /** The YouTube app on the phones plus youtube.com. */
    youtube: Compared<number>
    web: Compared<number>
  }
  /** The date of the newest iPhone session, or null. */
  iphoneSyncedTo: string | null
  doomPerDay: { date: string; appMin: number; webMin: number }[]
  limitMin: number
  /** TV time in this range comes from the TV's apps over ADB (else from Jellyfin plays on the TV). */
  tvFromApps: boolean
  devices: { key: DeviceKey; label: string; minutes: number; previous: number }[]
}

export type DoomRow = { label: string; appMin: number; webMin: number; previous: number; sub: string; icon: string | null }
export type AppRow = { bundleId: string; name: string; device: 'Mac' | 'iPhone' | 'Android' | 'TV'; minutes: number; previous: number; icon: string | null }
export type SiteRow = { domain: string; minutes: number; previous: number; doom: boolean; icon: string }
export type HeatCell = { weekday: number; hour: number; minutes: number; doomMinutes: number }
/** One local date of screen time; `saved` is false before screen time was first received. */
export type DayHeatCell = { date: string; minutes: number; doomMinutes: number; saved: boolean }
