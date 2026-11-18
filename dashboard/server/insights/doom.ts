import type { Db } from '../db/client'
import type { EventRow } from '../events/store'
import { getSetting } from '../settings/store'

export type DoomEntry = { label: string; bundleIds: string[]; domains: string[] }

export const DEFAULT_DOOM_LIST: DoomEntry[] = [
  { label: 'Instagram', bundleIds: ['com.burbn.instagram'], domains: ['instagram.com'] },
  { label: 'TikTok', bundleIds: ['com.zhiliaoapp.musically'], domains: ['tiktok.com'] },
  { label: 'X', bundleIds: ['com.atebits.Tweetie2'], domains: ['x.com', 'twitter.com'] },
  { label: 'Reddit', bundleIds: ['com.reddit.Reddit'], domains: ['reddit.com'] },
  { label: 'YouTube', bundleIds: ['com.google.ios.youtube'], domains: ['youtube.com'] },
]

export const DEFAULT_DOOM_LIMIT_MIN = 60

export async function getDoomSettings(db: Db): Promise<{ list: DoomEntry[]; limitMin: number }> {
  const list = await getSetting<DoomEntry[]>(db, 'screentime.doomList')
  const limitMin = await getSetting<number>(db, 'screentime.doomLimitMin')
  return {
    list: Array.isArray(list) ? list : DEFAULT_DOOM_LIST,
    limitMin: typeof limitMin === 'number' && Number.isFinite(limitMin) ? limitMin : DEFAULT_DOOM_LIMIT_MIN,
  }
}

const bareDomain = (d: string) => d.toLowerCase().replace(/^www\./, '')

/** The doom-list label an event matches, or null. Bundle ids match exactly; domains match themselves and subdomains. */
export function doomLabel(e: EventRow, list: DoomEntry[]): string | null {
  const data = e.data as Record<string, unknown>
  if (e.source === 'screentime' && typeof data.bundleId === 'string') {
    const id = data.bundleId
    return list.find(d => d.bundleIds.includes(id))?.label ?? null
  }
  if (e.source === 'web' && typeof data.domain === 'string') {
    const domain = bareDomain(data.domain)
    return list.find(d => d.domains.some((x) => {
      const entry = bareDomain(x)
      return domain === entry || domain.endsWith(`.${entry}`)
    }))?.label ?? null
  }
  return null
}
