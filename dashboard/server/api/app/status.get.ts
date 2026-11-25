import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { getDb } from '../../db/client'
import { queryRows } from '../../lib/sql'
import { appExpiry, getAppDevices } from '../../settings/appDevices'
import { lastShortcutSession } from '../../sources/screentime/appEvents'
import { iphoneSyncedTo } from '../../insights/screentime'

const Query = z.object({ deviceId: z.string().min(1).max(100) })
const iso = (v: Date | string | null) => (v === null ? null : new Date(v).toISOString())

/** What the dashboard has from one phone install: last uploads, and how far back its health data reaches. */
export default defineEventHandler(async (event) => {
  if (!event.context.device) throw createError({ statusCode: 401, statusMessage: 'Use a device token' })
  const q = Query.safeParse(getQuery(event))
  if (!q.success) throw createError({ statusCode: 400, statusMessage: 'deviceId is needed' })
  const db = getDb()
  const [devices, [range], shortcuts, synced, [web]] = await Promise.all([
    getAppDevices(db),
    queryRows<{ newest: Date | string | null; oldest: Date | string | null }>(db, sql`
      select max(start_at) as newest, min(start_at) as oldest from health_bucket where device_id = ${q.data.deviceId}`),
    lastShortcutSession(db),
    iphoneSyncedTo(db),
    queryRows<{ at: Date | string | null }>(db, sql`select max(end_at) as at from event where source = 'web' and kind = 'visit'`),
  ])
  const d = devices[q.data.deviceId]
  return {
    screentime: { lastIngestAt: d?.lastScreentimeAt ?? null, iphoneSyncedTo: synced },
    health: { lastIngestAt: d?.lastHealthAt ?? null, newestBucket: iso(range?.newest ?? null), oldestBucket: iso(range?.oldest ?? null) },
    /** The iPhone app's signature (null on Android). */
    app: appExpiry(d?.appExpiresAt),
    /** The newest live iPhone session from the Shortcuts feed (the app's "Test it" row). */
    shortcuts,
    /** When the browser extension's newest visit ended (the Mac's Websites card). */
    web: { lastVisitAt: iso(web?.at ?? null) },
  }
})
