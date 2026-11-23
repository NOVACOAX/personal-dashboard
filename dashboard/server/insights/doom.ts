import { z } from 'zod'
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

/**
 * The Android package of each iPhone app on the list (stage 2 spec §5: Android package names join the doom list).
 * Added to every entry that names the iPhone app, saved lists included, so the Android phone counts at once.
 */
export const ANDROID_TWINS: Record<string, string[]> = {
  'com.burbn.instagram': ['com.instagram.android'],
  'com.zhiliaoapp.musically': ['com.ss.android.ugc.trill'],
  'com.atebits.Tweetie2': ['com.twitter.android'],
  'com.reddit.Reddit': ['com.reddit.frontpage'],
  'com.google.ios.youtube': ['com.google.android.youtube'],
  'com.facebook.Facebook': ['com.facebook.katana'],
  'com.toyopagroup.picaboo': ['com.snapchat.android'],
  'com.burbn.barcelona': ['com.instagram.barcelona'],
}

/** Each entry with the Android twins of its iPhone ids added (TikTok's package is the same on both). */
export const withAndroidTwins = (list: DoomEntry[]): DoomEntry[] => list.map((d) => {
  const twins = d.bundleIds.flatMap(id => ANDROID_TWINS[id] ?? []).filter(id => !d.bundleIds.includes(id))
  return twins.length ? { ...d, bundleIds: [...d.bundleIds, ...twins] } : d
})

/** A plain host name such as `x.com` or `m.youtube.com`: no scheme, path or port. Saved lowercase. */
const Domain = z.string().trim().regex(/^(?=.{1,253}$)([a-z0-9-]+\.)+[a-z]{2,}$/i, 'domains must be plain host names like x.com').transform(d => d.toLowerCase())

export const DoomEntrySchema = z.object({
  label: z.string().trim().min(1).max(40),
  bundleIds: z.array(z.string().trim().min(1).max(200)).max(20),
  domains: z.array(Domain).max(20),
})
export const DoomListSchema = z.array(DoomEntrySchema).max(30)
export const DoomLimitSchema = z.number().int().min(5).max(600)
/** The body of PUT /api/settings/doom-list, and what getDoomSettings accepts from the stored settings. */
export const DoomSettingsSchema = z.object({ list: DoomListSchema, limitMin: DoomLimitSchema })

/** Stored settings that fail validation fall back to the defaults, so a bad value can never break a day or today. */
export async function getDoomSettings(db: Db): Promise<{ list: DoomEntry[]; limitMin: number }> {
  const [list, limitMin] = await Promise.all([getSetting<unknown>(db, 'screentime.doomList'), getSetting<unknown>(db, 'screentime.doomLimitMin')])
  const parsedList = DoomListSchema.safeParse(list)
  const parsedLimit = DoomLimitSchema.safeParse(limitMin)
  return {
    list: withAndroidTwins(parsedList.success ? parsedList.data : DEFAULT_DOOM_LIST),
    limitMin: parsedLimit.success ? parsedLimit.data : DEFAULT_DOOM_LIMIT_MIN,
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
