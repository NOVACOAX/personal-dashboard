import { sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '../db/client'
import { queryRows } from '../lib/sql'
import { appNameFor } from '../sources/screentime/names'
import { TV_APP_NAMES } from '../sources/tv/names'
import { getSetting, setSetting } from './store'

/** Names the user set by hand in Settings; they win over every other name. */
const MANUAL = 'screentime.appNamesManual'
type Names = Record<string, string | null>

const record = (v: unknown): Names => (v && typeof v === 'object' && !Array.isArray(v) ? v as Names : {})

async function sources(db: Db) {
  const [manual, store] = await Promise.all([getSetting<Names>(db, MANUAL), getSetting<Names>(db, 'screentime.appNames')])
  return { manual: record(manual), store: record(store) }
}

/** Every known app name, hand-set ones first: what the apps list, Today and the timeline read. */
export async function loadAppNames(db: Db): Promise<Record<string, string>> {
  const { manual, store } = await sources(db)
  const out: Record<string, string> = {}
  for (const id of new Set([...Object.keys(TV_APP_NAMES), ...Object.keys(store), ...Object.keys(manual)])) {
    const name = appNameFor(id, { manual, store, tv: TV_APP_NAMES })
    if (name) out[id] = name
  }
  return out
}

export type AppNameEntry = { id: string; platform: string; name: string | null; manual: string | null; minutes30d: number }

/** Apps seen in the last 30 days, unnamed first, then by time. */
export async function listAppNames(db: Db, now = new Date()): Promise<{ apps: AppNameEntry[] }> {
  const { manual, store } = await sources(db)
  const rows = await queryRows<{ id: string; platform: string | null; minutes: number | string }>(db, sql`
    select data->>'bundleId' as id, data->>'platform' as platform,
      sum(extract(epoch from (coalesce(end_at, start_at) - start_at))) / 60 as minutes
    from event
    where source = 'screentime' and kind = 'app' and data->>'bundleId' is not null
      and start_at >= ${new Date(now.getTime() - 30 * 86_400_000).toISOString()}
    group by 1, 2`)
  // One row per app: its total, under the device it was used on most.
  const byId = new Map<string, { platform: string; top: number; minutes: number }>()
  for (const r of rows) {
    const m = Number(r.minutes)
    const cur = byId.get(r.id) ?? { platform: r.platform ?? '', top: -1, minutes: 0 }
    if (m > cur.top) Object.assign(cur, { platform: r.platform ?? '', top: m })
    cur.minutes += m
    byId.set(r.id, cur)
  }
  const apps = [...byId].map(([id, r]) => ({
    id,
    platform: r.platform,
    name: appNameFor(id, { store, tv: TV_APP_NAMES }),
    manual: appNameFor(id, { manual }),
    minutes30d: Math.round(r.minutes * 10) / 10,
  }))
  const unnamed = (a: AppNameEntry) => (a.name === null && a.manual === null ? 0 : 1)
  return { apps: apps.sort((a, b) => unnamed(a) - unnamed(b) || b.minutes30d - a.minutes30d || a.id.localeCompare(b.id)) }
}

/** Set (or with null, clear) a hand-set name. */
export async function saveAppName(db: Db, id: string, name: string | null): Promise<void> {
  const manual = { ...(await sources(db)).manual }
  if (name === null) delete manual[id]
  else manual[id] = name
  await setSetting(db, MANUAL, manual)
}

export const AppNameBody = z.object({
  id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/, 'Not an app id'),
  name: z.string().trim().min(1).max(80).nullable(),
})
