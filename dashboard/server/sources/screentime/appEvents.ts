import { sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '../../db/client'
import { upsertEvents } from '../../events/store'
import { getSetting, setSetting } from '../../settings/store'
import { getDoomSettings } from '../../insights/doom'
import { once } from '../../habits/store'
import { queryRows } from '../../lib/sql'

/**
 * The iPhone's live "app opened / closed" feed (stage 2 build 3): a Shortcuts automation runs Hearth's "Log app event"
 * action, which posts here. Each opened → closed pair becomes a **provisional** iPhone screen-time session
 * (`via: 'shortcuts'`), counted like any iPhone session until the Mac helper's Biome batch for that period replaces
 * it (`dropCoveredShortcutSessions`, main design §5.3).
 */
export const AppEventPayload = z.object({
  clientId: z.string().min(1).max(100),
  deviceId: z.string().min(1).max(100),
  bundleId: z.string().trim().min(1).max(300).optional(),
  appName: z.string().trim().min(1).max(200).optional(),
  event: z.enum(['opened', 'closed']),
  at: z.string().datetime({ offset: true }),
  utcOffsetMin: z.number().int().min(-840).max(840),
}).refine(p => p.bundleId || p.appName, 'bundleId or appName is needed')
export type AppEventPayload = z.infer<typeof AppEventPayload>

/** A session with no "closed" (the phone locked, the app was killed) ends after this long. */
export const OPEN_CAP_MS = 30 * 60_000
/** Shortcut sessions are stored under the iPhone's name, as the Mac helper's Biome sessions are. */
const IPHONE = 'iPhone'

type OpenApp = { bundleId: string; appName: string; at: string; clientId: string; utcOffsetMin: number }
type OpenApps = Record<string, OpenApp>
const OPEN_KEY = 'screentime.iosOpen'

export type AppEventResult = { ok: true; session?: { start: string; end: string } }

/** An app name from Shortcuts → the bundle id the rest of the dashboard knows it by. */
async function resolveApp(db: Db, p: AppEventPayload): Promise<{ bundleId: string; appName: string }> {
  const names = (await getSetting<Record<string, string | null>>(db, 'screentime.appNames')) ?? {}
  if (p.bundleId) return { bundleId: p.bundleId, appName: p.appName ?? names[p.bundleId] ?? p.bundleId }
  const name = p.appName!
  const want = name.toLowerCase()
  const { list } = await getDoomSettings(db)
  // The first id of a doom entry is the iPhone's (the Android twins are added after it).
  const doom = list.find(d => d.label.toLowerCase() === want && d.bundleIds.length)
  if (doom) return { bundleId: doom.bundleIds[0]!, appName: doom.label }
  const known = Object.entries(names).find(([id, n]) => n?.toLowerCase() === want && !id.includes('android'))
  if (known) return { bundleId: known[0], appName: known[1]! }
  return { bundleId: `shortcut:${name}`, appName: name }
}

/** Store one opened → ended session; a session longer than the cap is cut at the cap. */
async function closeSession(db: Db, deviceId: string, open: OpenApp, endMs: number): Promise<{ start: string; end: string } | undefined> {
  const startMs = Date.parse(open.at)
  const end = Math.min(endMs, startMs + OPEN_CAP_MS)
  if (end <= startMs) return undefined
  await upsertEvents(db, [{
    source: 'screentime',
    kind: 'app',
    startAt: new Date(startMs),
    endAt: new Date(end),
    utcOffsetMin: open.utcOffsetMin,
    device: IPHONE,
    externalId: `shortcut:${open.clientId}`,
    provisional: true,
    data: { platform: 'ios', bundleId: open.bundleId, appName: open.appName, deviceId, durationSec: Math.round((end - startMs) / 100) / 10, via: 'shortcuts' },
  }])
  return { start: new Date(startMs).toISOString(), end: new Date(end).toISOString() }
}

/**
 * One opened/closed event. `closed` ends the open app's session; `opened` while another app is open ends that one
 * first; a session with no close ends at the cap; a replayed client id changes nothing; `closed` with nothing (or
 * another app) open is ignored. Throws (→ 400) on a malformed payload.
 */
export async function ingestAppEvent(db: Db, body: unknown): Promise<AppEventResult> {
  const p = AppEventPayload.parse(body)
  return once(db, p.clientId, 'app-event', async () => {
    const app = await resolveApp(db, p)
    const t = Date.parse(p.at)
    const all = (await getSetting<OpenApps>(db, OPEN_KEY)) ?? {}
    const open = all[p.deviceId]
    // An event older than the open app (a late copy) can't change it.
    if (open && t < Date.parse(open.at)) return { ok: true } as AppEventResult
    let session: { start: string; end: string } | undefined
    if (p.event === 'opened') {
      if (open) session = await closeSession(db, p.deviceId, open, t)
      all[p.deviceId] = { ...app, at: new Date(t).toISOString(), clientId: p.clientId, utcOffsetMin: p.utcOffsetMin }
    } else {
      if (!open || open.bundleId !== app.bundleId) return { ok: true } as AppEventResult
      session = await closeSession(db, p.deviceId, open, t)
      delete all[p.deviceId]
    }
    await setSetting(db, OPEN_KEY, all)
    return session ? { ok: true, session } : { ok: true }
  })
}

/**
 * The Mac helper's Biome batch for the iPhone covers `[firstStart, lastEnd]` exactly: drop the shortcut sessions that
 * overlap it, and any app still open from before its end (it would otherwise come back as a capped session).
 */
export async function dropCoveredShortcutSessions(db: Db, sessions: { start: number; end: number }[]): Promise<void> {
  if (!sessions.length) return
  const first = new Date(Math.min(...sessions.map(s => s.start)) * 1000).toISOString()
  const last = new Date(Math.max(...sessions.map(s => s.end)) * 1000).toISOString()
  await db.execute(sql`delete from event where source = 'screentime' and kind = 'app' and provisional
    and data->>'via' = 'shortcuts' and coalesce(end_at, start_at) > ${first}::timestamptz and start_at <= ${last}::timestamptz`)
  const all = (await getSetting<OpenApps>(db, OPEN_KEY)) ?? {}
  const kept = Object.fromEntries(Object.entries(all).filter(([, o]) => Date.parse(o.at) > Date.parse(last)))
  if (Object.keys(kept).length !== Object.keys(all).length) await setSetting(db, OPEN_KEY, kept)
}

/** The newest live session, for the app's "Test it" row. */
export async function lastShortcutSession(db: Db): Promise<{ app: string; start: string; end: string; durationSec: number } | null> {
  const [r] = await queryRows<{ start_at: Date | string; end_at: Date | string; app: string | null; bundle_id: string; dur: number }>(db, sql`
    select start_at, end_at, data->>'appName' as app, data->>'bundleId' as bundle_id, (data->>'durationSec')::float8 as dur
    from event where source = 'screentime' and kind = 'app' and data->>'via' = 'shortcuts'
    order by start_at desc limit 1`)
  if (!r) return null
  return { app: r.app ?? r.bundle_id, start: new Date(r.start_at).toISOString(), end: new Date(r.end_at).toISOString(), durationSec: Number(r.dur) }
}
