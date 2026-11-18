import { z } from 'zod'
import type { Db } from '../../db/client'
import { type NewEvent, upsertEvents } from '../../events/store'

/** A site name only (the extension never sends full addresses): letters, digits, dots, dashes, colons for IPv6. */
const Domain = z.string().min(1).max(253).regex(/^[a-z0-9._\-:[\]]+$/i, 'domain only, not a full address')
const Visit = z.object({ domain: Domain, start: z.number(), end: z.number() })
  .refine(v => v.end > v.start && v.end - v.start <= 86_400_000, 'visit must last between 0 and 24 h')
export const WebPayload = z.object({ browser: z.string().max(40).default('Chrome'), visits: z.array(z.unknown()).max(5000) })

/** Website visits from browser-extension/ (ms timestamps). `device` is the uploading token's name. */
export async function ingestWeb(db: Db, device: string, body: unknown): Promise<{ ok: true; stored: number; skipped: number }> {
  const p = WebPayload.parse(body)
  // One bad visit must not sink the batch (the extension would retry it forever): skip it.
  const visits = p.visits.map(v => Visit.safeParse(v)).filter(r => r.success).map(r => r.data!)
  const events: NewEvent[] = visits.map(v => ({
    source: 'web',
    kind: 'visit',
    startAt: new Date(v.start),
    endAt: new Date(v.end),
    device,
    externalId: `${device}:${v.domain}:${v.start}`,
    data: { domain: v.domain.toLowerCase(), browser: p.browser, durationSec: Math.round((v.end - v.start) / 100) / 10 },
  }))
  await upsertEvents(db, events)
  return { ok: true, stored: events.length, skipped: p.visits.length - visits.length }
}
