import { inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '../../db/client'
import { event } from '../../db/schema'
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
 *
 * Events can arrive late and out of order (the action queues them while Tailscale is off, and the app sends the
 * queue later, while newer events go straight out). So each phone's recent events are kept in a log, and its
 * sessions are rebuilt from the log in time order on every event. All of it runs under one advisory lock, so two
 * events at once (switching apps fires "closed" and "opened" together) never lose each other.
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
/** How far back a phone's events are kept to rebuild its sessions; a later arrival than this is too late. */
export const LOG_WINDOW_MS = 48 * 3600_000
/** Shortcut sessions are stored under the iPhone's name, as the Mac helper's Biome sessions are. */
const IPHONE = 'iPhone'

type LoggedEvent = { clientId: string; bundleId: string; appName: string; event: 'opened' | 'closed'; at: string; utcOffsetMin: number }
type EventLog = Record<string, LoggedEvent[]>
const LOG_KEY = 'screentime.iosEvents'

export type AppEventResult = { ok: true; session?: { start: string; end: string } }
type Session = { open: LoggedEvent; end: number }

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

/**
 * The sessions a phone's events make, in time order: `closed` ends the open app's session; `opened` while another
 * app is open ends that one first; a session with no close ends at the cap; `closed` with nothing (or another app)
 * open is ignored. Also returns the app still open.
 */
function sessionsOf(log: LoggedEvent[]): { sessions: Session[]; open: LoggedEvent | null } {
  const sorted = [...log].sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.event === b.event ? 0 : a.event === 'closed' ? -1 : 1))
  const sessions: Session[] = []
  let open: LoggedEvent | null = null
  const end = (o: LoggedEvent, at: number) => {
    const e = Math.min(at, Date.parse(o.at) + OPEN_CAP_MS)
    if (e > Date.parse(o.at)) sessions.push({ open: o, end: e })
  }
  for (const e of sorted) {
    const t = Date.parse(e.at)
    if (e.event === 'opened') {
      if (open) end(open, t)
      open = e
    } else if (open && open.bundleId === e.bundleId) {
      end(open, t)
      open = null
    }
  }
  return { sessions, open }
}

const externalId = (s: Session) => `shortcut:${s.open.clientId}`

/** Rebuilds one phone's provisional sessions from its log: stores the sessions it makes, drops the ones it no longer makes. */
async function rebuild(db: Db, deviceId: string, log: LoggedEvent[]): Promise<Session[]> {
  const { sessions } = sessionsOf(log)
  if (log.length) {
    const from = new Date(Math.min(...log.map(e => Date.parse(e.at)))).toISOString()
    const keep = new Set(sessions.map(externalId))
    const stored = await queryRows<{ id: number; external_id: string }>(db, sql`select id, external_id from event
      where source = 'screentime' and kind = 'app' and provisional and data->>'via' = 'shortcuts'
        and data->>'deviceId' = ${deviceId} and start_at >= ${from}::timestamptz`)
    const drop = stored.filter(r => !keep.has(r.external_id)).map(r => Number(r.id))
    if (drop.length) await db.delete(event).where(inArray(event.id, drop))
  }
  await upsertEvents(db, sessions.map(s => {
    const startMs = Date.parse(s.open.at)
    return {
      source: 'screentime',
      kind: 'app',
      startAt: new Date(startMs),
      endAt: new Date(s.end),
      utcOffsetMin: s.open.utcOffsetMin,
      device: IPHONE,
      externalId: externalId(s),
      provisional: true,
      data: { platform: 'ios', bundleId: s.open.bundleId, appName: s.open.appName, deviceId, durationSec: Math.round((s.end - startMs) / 100) / 10, via: 'shortcuts' },
    }
  }))
  return sessions
}

/** Runs [fn] in a transaction holding the live feed's lock: one event (or Mac batch) at a time. */
const locked = <T>(db: Db, fn: (tx: Db) => Promise<T>): Promise<T> =>
  db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('screentime.iosEvents'))`)
    return fn(tx as unknown as Db)
  }) as Promise<T>

/** One opened/closed event. A replayed client id changes nothing. Throws (→ 400) on a malformed payload. */
export async function ingestAppEvent(db: Db, body: unknown): Promise<AppEventResult> {
  const p = AppEventPayload.parse(body)
  return locked(db, tx => once(tx, p.clientId, 'app-event', async () => {
    const app = await resolveApp(tx, p)
    const t = Date.parse(p.at)
    const all = (await getSetting<EventLog>(tx, LOG_KEY)) ?? {}
    const mine = all[p.deviceId] ?? []
    const newest = Math.max(t, ...mine.map(e => Date.parse(e.at)))
    // Too old to place among the phone's recent events (the Mac batch covers that far back anyway).
    if (t < newest - LOG_WINDOW_MS) return { ok: true } as AppEventResult
    const log = [...mine.filter(e => e.clientId !== p.clientId), { ...app, clientId: p.clientId, event: p.event, at: new Date(t).toISOString(), utcOffsetMin: p.utcOffsetMin }]
      .filter(e => Date.parse(e.at) >= newest - LOG_WINDOW_MS)
    all[p.deviceId] = log
    await setSetting(tx, LOG_KEY, all)
    const sessions = await rebuild(tx, p.deviceId, log)
    // The session this event ended, if it ended one.
    const s = sessions.find(x => x.end === t && (p.event === 'opened' || x.open.bundleId === app.bundleId) && x.open.clientId !== p.clientId)
    return s ? { ok: true, session: { start: new Date(Date.parse(s.open.at)).toISOString(), end: new Date(s.end).toISOString() } } : { ok: true }
  }))
}

/**
 * The Mac helper's Biome batch for the iPhone covers `[firstStart, lastEnd]` exactly: drop the shortcut sessions that
 * overlap it, and the logged events up to its end (an app still open then would otherwise come back as a capped
 * session).
 */
export async function dropCoveredShortcutSessions(db: Db, sessions: { start: number; end: number }[]): Promise<void> {
  if (!sessions.length) return
  const first = new Date(Math.min(...sessions.map(s => s.start)) * 1000).toISOString()
  const lastMs = Math.max(...sessions.map(s => s.end)) * 1000
  await locked(db, async (tx) => {
    await tx.execute(sql`delete from event where source = 'screentime' and kind = 'app' and provisional
      and data->>'via' = 'shortcuts' and coalesce(end_at, start_at) > ${first}::timestamptz and start_at <= ${new Date(lastMs).toISOString()}::timestamptz`)
    const all = (await getSetting<EventLog>(tx, LOG_KEY)) ?? {}
    let changed = false
    for (const [id, log] of Object.entries(all)) {
      const kept = log.filter(e => Date.parse(e.at) > lastMs)
      if (kept.length !== log.length) {
        all[id] = kept
        changed = true
      }
    }
    if (changed) await setSetting(tx, LOG_KEY, all)
  })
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
