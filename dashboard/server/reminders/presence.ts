import { and, desc, eq, gte, lt, lte } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '../db/client'
import { presence, reminderDevice } from '../db/schema'

// ---- constants (spec §10: the builder's call, fixed in the build 2 plan) ----
const MIN = 60_000
/** In use "now": used within this. */
export const ACTIVE_NOW = 3 * MIN
/** A gap this long with nothing in use on any device ends a sitting spell. */
export const IDLE_GAP = 10 * MIN
/** Nothing in use for this long: asleep or offline, so nothing is sent. */
export const ASLEEP = 45 * MIN
/** A walk: at least this many steps within any 5 consecutive minutes. */
export const WALK_STEPS = 60
export const WALK_WINDOW = 5 * MIN
/** OwnTracks: a fix this far from the phone's previous fix is a move. */
export const MOVE_M = 200
/** The Mac gets a reminder when it was in use within this. */
export const MAC_ACTIVE = 2 * MIN
/** A presence ping counts as in use over [at − 60 s, at] when the device was idle less than this. */
export const PING_IDLE_SEC = 120
const PING_SPAN = 60_000

export type Kind = 'mac' | 'iphone' | 'android' | 'tv'
/** In use over [start, end]: screen time, presence pings, Jellyfin or the TV playing. */
export interface Span { kind: Kind, start: Date, end: Date }
export interface Signals {
  /** The last 6 h. */
  use: Span[]
  /** Steps per minute, combined over phones, the last 6 h. */
  stepMinutes: { at: Date, steps: number }[]
  /** The end of the newest health upload per phone. */
  stepsKnownUntil: Partial<Record<'iphone' | 'android', Date>>
  /** OwnTracks fixes more than MOVE_M from that phone's previous fix. */
  moves: Date[]
  /** The newest Mac ping, under 2 min old, says video is playing. */
  macVideo: boolean
}

// ---- ingest ----

export const PresenceBody = z.object({
  at: z.string().datetime({ offset: true }),
  idleSec: z.number().int().min(0).max(86_400),
  video: z.boolean(),
  /** Mac Hearth: its ntfy listener has the stream open. Left out reads as not listening. */
  listening: z.boolean().optional(),
})

/** Store one ping. The device's kind is never taken from the body: it comes from `reminder_device` when read. */
export async function storePresence(db: Db, deviceTokenId: number, body: z.infer<typeof PresenceBody>): Promise<void> {
  await db.insert(presence).values({ deviceTokenId, at: new Date(body.at), idleSec: body.idleSec, video: body.video, listening: body.listening ?? null })
}

/** In-use spans from pings in [from, to], for devices with a kind. Idle pings give none. */
export async function presenceSpans(db: Db, from: Date, to: Date): Promise<Span[]> {
  const rows = await db.select({ at: presence.at, kind: reminderDevice.kind }).from(presence)
    .innerJoin(reminderDevice, eq(reminderDevice.deviceTokenId, presence.deviceTokenId))
    .where(and(gte(presence.at, from), lte(presence.at, to), lt(presence.idleSec, PING_IDLE_SEC)))
    .orderBy(presence.at)
  return rows.flatMap(r => (r.kind ? [{ kind: r.kind, start: new Date(r.at.getTime() - PING_SPAN), end: r.at }] : []))
}

/** Whether the newest Mac ping, under MAC_ACTIVE old, says video is playing. */
export async function macVideoNow(db: Db, now: Date): Promise<boolean> {
  const [row] = await db.select({ video: presence.video }).from(presence)
    .innerJoin(reminderDevice, eq(reminderDevice.deviceTokenId, presence.deviceTokenId))
    .where(and(eq(reminderDevice.kind, 'mac'), gte(presence.at, new Date(now.getTime() - MAC_ACTIVE)), lte(presence.at, now)))
    .orderBy(desc(presence.at)).limit(1)
  return row?.video ?? false
}

/**
 * Whether Mac Hearth is listening now: the newest Mac ping, under MAC_ACTIVE old, says `listening: true`. A Mac whose
 * listener is down (Tailscale off, ntfy unreachable, Hearth quit) must not take a reminder nobody will see.
 */
export async function macListeningNow(db: Db, now: Date): Promise<boolean> {
  const [row] = await db.select({ listening: presence.listening }).from(presence)
    .innerJoin(reminderDevice, eq(reminderDevice.deviceTokenId, presence.deviceTokenId))
    .where(and(eq(reminderDevice.kind, 'mac'), gte(presence.at, new Date(now.getTime() - MAC_ACTIVE)), lte(presence.at, now)))
    .orderBy(desc(presence.at)).limit(1)
  return row?.listening === true
}

/** The newest ping per Mac device: when, and whether its listener was open (Settings › Reminders). */
export async function newestMacPings(db: Db): Promise<Map<number, { at: Date, listening: boolean }>> {
  const rows = await db.selectDistinctOn([presence.deviceTokenId], { id: presence.deviceTokenId, at: presence.at, listening: presence.listening })
    .from(presence).innerJoin(reminderDevice, eq(reminderDevice.deviceTokenId, presence.deviceTokenId))
    .where(eq(reminderDevice.kind, 'mac')).orderBy(presence.deviceTokenId, desc(presence.at))
  return new Map(rows.map(r => [r.id, { at: r.at, listening: r.listening === true }]))
}

// ---- pure ----

const clip = (d: Date, now: Date) => (d > now ? now : d)
const t = (d: Date) => d.getTime()

/** When each kind was last in use, up to now. */
export function lastUse(sig: Signals, now: Date): Partial<Record<Kind, Date>> {
  const out: Partial<Record<Kind, Date>> = {}
  for (const s of sig.use) {
    if (s.start > now) continue
    const end = clip(s.end, now)
    if (!out[s.kind] || end > out[s.kind]!) out[s.kind] = end
  }
  return out
}

/** The kinds in use within ACTIVE_NOW. */
export function activeKinds(sig: Signals, now: Date): Kind[] {
  return (Object.entries(lastUse(sig, now)) as [Kind, Date][]).filter(([, d]) => t(now) - t(d) <= ACTIVE_NOW).map(([k]) => k)
}

/** The end of the last walk (WALK_STEPS within WALK_WINDOW): the minute after its last step. */
function lastWalkEnd(sig: Signals, now: Date): number | null {
  const mins = sig.stepMinutes.filter(m => m.steps > 0 && m.at <= now).sort((a, b) => t(a.at) - t(b.at))
  let end: number | null = null
  for (let i = 0; i < mins.length; i++) {
    let sum = 0
    for (let j = i; j >= 0 && t(mins[i]!.at) - t(mins[j]!.at) < WALK_WINDOW; j--) sum += mins[j]!.steps
    if (sum >= WALK_STEPS) end = t(mins[i]!.at) + MIN
  }
  return end
}

/**
 * The current sitting spell (spec §5.2), or null when nothing was in use within ASLEEP (asleep or offline).
 * It started at the latest of: the end of the last walk, the last move, and the end of the last gap of IDLE_GAP or
 * more with nothing in use on any device (or the first use seen). Idle for IDLE_GAP right now means it restarts now.
 * `confirmed` is false when a phone was in use during it after that phone's steps were last known (more than
 * ACTIVE_NOW after), or with no step data from that phone at all, at a time the Mac or TV wasn't also in use: a walk
 * could hide there (§5.2 "never on stale data": only when the phone is the only signal). Mac and TV use need no
 * step data.
 */
export function sittingSpell(sig: Signals, now: Date): { since: Date, minutes: number, confirmed: boolean } | null {
  const spans = sig.use.filter(s => s.start <= now).map(s => ({ kind: s.kind, start: t(s.start), end: t(clip(s.end, now)) }))
    .sort((a, b) => a.start - b.start)
  if (!spans.length) return null
  const lastEnd = Math.max(...spans.map(s => s.end))
  if (t(now) - lastEnd > ASLEEP) return null
  if (t(now) - lastEnd >= IDLE_GAP) return { since: now, minutes: 0, confirmed: true }

  // The start of the last stretch of use not broken by an IDLE_GAP.
  let stretch = spans[0]!.start
  let reach = spans[0]!.end
  for (const s of spans.slice(1)) {
    if (s.start - reach >= IDLE_GAP) stretch = s.start
    reach = Math.max(reach, s.end)
  }
  const moves = sig.moves.filter(m => m <= now).map(t)
  const since = Math.min(t(now), Math.max(stretch, lastWalkEnd(sig, now) ?? -Infinity, ...moves))

  // Phone use the Mac or TV doesn't already cover, after that phone's steps were last known, could hide a walk.
  const seated = spans.filter(s => s.kind === 'mac' || s.kind === 'tv')
  const uncovered = (from: number, to: number): number => {
    let left: [number, number][] = [[from, to]]
    for (const c of seated) {
      left = left.flatMap(([a, b]): [number, number][] => (c.end <= a || c.start >= b ? [[a, b]] : [[a, Math.max(a, c.start)], [Math.min(b, c.end), b]]))
        .filter(([a, b]) => b > a)
    }
    return left.reduce((n, [a, b]) => n + (b - a), 0)
  }
  const confirmed = spans.every((s) => {
    if (s.kind !== 'iphone' && s.kind !== 'android') return true
    const known = sig.stepsKnownUntil[s.kind]
    const staleFrom = Math.max(s.start, since, known === undefined ? -Infinity : t(known) + ACTIVE_NOW)
    return staleFrom >= s.end || uncovered(staleFrom, s.end) === 0
  })
  return { since: new Date(since), minutes: Math.floor((t(now) - since) / MIN), confirmed }
}
