import { z } from 'zod'
import type { Db } from '../../db/client'
import { type NewEvent, upsertEvents } from '../../events/store'

/** A site name only (the extension never sends full addresses): letters, digits, dots, dashes, colons for IPv6. */
const Domain = z.string().min(1).max(253).regex(/^[a-z0-9._\-:[\]]+$/i, 'domain only, not a full address')
const Visit = z.object({ domain: Domain, start: z.number(), end: z.number() })
  .refine(v => v.end > v.start && v.end - v.start <= 86_400_000, 'visit must last between 0 and 24 h')
/** A YouTube video watched on youtube.com (browser-extension/youtube.js): seconds it actually played. */
const Video = z.object({
  videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
  title: z.string().max(300),
  channel: z.string().max(300).nullable(),
  start: z.number(),
  end: z.number(),
  playedSec: z.number().min(0).max(86_400),
}).refine(v => v.start < v.end, 'start before end')
export const WebPayload = z.object({ browser: z.string().max(40).default('Chrome'), visits: z.array(z.unknown()).max(5000), videos: z.array(z.unknown()).max(1000).default([]) })

/** Website visits from browser-extension/ (ms timestamps). `device` is the uploading token's name. */
export async function ingestWeb(db: Db, device: string, body: unknown): Promise<{ ok: true; stored: number; skipped: number; videos: number }> {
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
  // A bad video is skipped the same way; the visits are stored regardless.
  const videos = p.videos.map(v => Video.safeParse(v)).filter(r => r.success).map(r => r.data!)
  for (const v of videos) {
    const seconds = Math.round(v.playedSec)
    events.push({
      source: 'youtube', kind: 'watch', startAt: new Date(v.start), endAt: new Date(v.start + seconds * 1000), device,
      externalId: `${device}:yt:${v.videoId}:${v.start}`,
      data: { videoId: v.videoId, title: v.title, channel: v.channel, seconds, device: 'mac', origin: 'extension', owner: 'mine' },
    })
  }
  await upsertEvents(db, events)
  return { ok: true, stored: events.length - videos.length, skipped: p.visits.length - visits.length, videos: videos.length }
}
