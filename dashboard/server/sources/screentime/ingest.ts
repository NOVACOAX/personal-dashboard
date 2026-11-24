import { z } from 'zod'
import type { Db } from '../../db/client'
import { type NewEvent, upsertEvents } from '../../events/store'
import { getSetting, setSetting } from '../../settings/store'
import { iconCacheDir, saveAppIcons } from '../../images/icons'
import { touchAppDevices } from '../../settings/appDevices'
import { dropCoveredShortcutSessions } from './appEvents'

/** What mac-helper/screentime-helper sends (Sources/ScreenTimeCore/Report.swift `Payload`). */
const Session = z.object({ bundleId: z.string().min(1).max(300), start: z.number(), end: z.number() })
  .refine(s => s.end > s.start && s.end - s.start <= 86_400, 'session must last between 0 and 24 h')
const Device = z.object({
  id: z.string().min(1).max(100),
  name: z.string().min(1).max(100),
  platform: z.enum(['ios', 'macos', 'android', 'unknown']),
  osBuild: z.string().nullable().optional(),
  source: z.string().max(100),
  sessions: z.array(z.unknown()).max(200_000),
})
export const ScreentimePayload = z.object({
  helperVersion: z.string(),
  sentAt: z.number(),
  devices: z.array(Device).max(20),
  names: z.record(z.string(), z.string().max(200)).default({}),
  /** Mac app icons (bundle id → base64 PNG), each sent once; checked one by one in saveAppIcons. */
  icons: z.record(z.string(), z.string().max(400_000)).default({}),
})
export type ScreentimePayload = z.infer<typeof ScreentimePayload>

/** Valid sessions only; a bad one (e.g. an empty app id) is skipped rather than failing the upload. */
const validSessions = (sessions: unknown[]) => sessions.map(s => Session.safeParse(s)).filter(r => r.success).map(r => r.data!)

export function screentimeToEvents(p: ScreentimePayload): NewEvent[] {
  return p.devices.flatMap(d => validSessions(d.sessions).map(s => ({
    source: 'screentime',
    kind: 'app',
    startAt: new Date(s.start * 1000),
    endAt: new Date(s.end * 1000),
    device: d.name,
    // Re-sends of the same session (every run overlaps the last 3 days) land on the same row.
    externalId: `${d.id}:${s.bundleId}:${s.start}`,
    data: { bundleId: s.bundleId, deviceId: d.id, platform: d.platform, durationSec: Math.round((s.end - s.start) * 10) / 10 },
  })))
}

/** Store a helper upload. Throws (→ 400) on a malformed payload. */
export async function ingestScreentime(db: Db, body: unknown, opts: { iconDir?: string } = {}): Promise<{ ok: true; stored: number; skipped: number; icons: number }> {
  const p = ScreentimePayload.parse(body)
  const icons = Object.keys(p.icons).length ? await saveAppIcons(p.icons, opts.iconDir ?? iconCacheDir()) : { saved: 0 }
  const events = screentimeToEvents(p)
  await upsertEvents(db, events)
  // Biome's exact iPhone sessions win over the live Shortcuts feed for the period they cover.
  for (const d of p.devices.filter(d => d.platform === 'ios')) await dropCoveredShortcutSessions(db, validSessions(d.sessions))
  if (Object.keys(p.names).length) {
    const known = (await getSetting<Record<string, string | null>>(db, 'screentime.appNames')) ?? {}
    await setSetting(db, 'screentime.appNames', { ...known, ...p.names })
  }
  await setSetting(db, 'screentime.lastIngestAt', new Date().toISOString())
  // Each uploader (the Mac helper, the Android app, the tv-apps job) sends only its own devices: merge by id so
  // one upload never drops another's devices. Uploaded entries win.
  const known = ((await getSetting<{ id: string; name: string; platform: string; osBuild: string | null }[]>(db, 'screentime.devices')) ?? []).filter(d => d?.id)
  const uploaded = p.devices.map(d => ({ id: d.id, name: d.name, platform: d.platform, osBuild: d.osBuild ?? null }))
  await setSetting(db, 'screentime.devices', [...uploaded, ...known.filter(d => !uploaded.some(u => u.id === d.id))])
  await touchAppDevices(db, p.devices.map(d => ({ id: d.id, name: d.name, platform: d.platform })), 'lastScreentimeAt')
  const total = p.devices.reduce((n, d) => n + d.sessions.length, 0)
  return { ok: true, stored: events.length, skipped: total - events.length, icons: icons.saved }
}
