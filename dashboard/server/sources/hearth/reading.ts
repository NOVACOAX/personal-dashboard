import { z } from 'zod'
import type { Db } from '../../db/client'
import { upsertEvents } from '../../events/store'

/**
 * Hearth's own log of reading in its Kavita reader (build 5): every session, online or offline, sent through its
 * outbox with a client UUID. Stored as `source 'hearth'` reading events; the counts keep Kavita's own sessions and
 * add only the minutes they don't cover (`insights/readingOverlap.ts`).
 */
export const ReadingPayload = z.object({
  clientId: z.string().uuid(),
  seriesId: z.number().int().positive(),
  volumeId: z.number().int().nonnegative(),
  chapterId: z.number().int().positive(),
  title: z.string().trim().min(1).max(500),
  format: z.enum(['epub', 'pdf']),
  startAt: z.string().datetime({ offset: true }),
  endAt: z.string().datetime({ offset: true }),
  startPage: z.number().int().nonnegative(),
  endPage: z.number().int().nonnegative(),
  pagesRead: z.number().int().nonnegative(),
  wordsRead: z.number().int().nonnegative().optional(),
  utcOffsetMin: z.number().int().min(-840).max(840),
})
export type ReadingPayload = z.infer<typeof ReadingPayload>

export class ReadingIngestError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

const MAX_MS = 12 * 3600_000
const AHEAD_MS = 5 * 60_000

export async function ingestReading(db: Db, body: unknown, now = new Date()): Promise<{ ok: true; externalId: string }> {
  const parsed = ReadingPayload.safeParse(body)
  if (!parsed.success) throw new ReadingIngestError(400, `Bad reading session: ${parsed.error.issues.slice(0, 3).map(i => `${i.path.join('.')}: ${i.message}`).join('; ')}`)
  const p = parsed.data
  const start = new Date(p.startAt)
  const end = new Date(p.endAt)
  if (end <= start) throw new ReadingIngestError(400, 'The session ends before it starts')
  if (end.getTime() - start.getTime() > MAX_MS) throw new ReadingIngestError(400, 'A reading session over 12 hours')
  if (start.getTime() > now.getTime() + AHEAD_MS) throw new ReadingIngestError(400, 'The session starts in the future')

  const externalId = `hearth:${p.clientId}`
  await upsertEvents(db, [{
    source: 'hearth',
    kind: 'reading',
    startAt: start,
    endAt: end,
    utcOffsetMin: p.utcOffsetMin,
    externalId,
    data: {
      seriesId: p.seriesId,
      chapterIds: [p.chapterId],
      volumeId: p.volumeId,
      seriesName: p.title,
      format: p.format,
      startPage: p.startPage,
      endPage: p.endPage,
      pagesRead: p.pagesRead,
      ...(p.wordsRead !== undefined ? { wordsRead: p.wordsRead } : {}),
      durationSec: Math.round((end.getTime() - start.getTime()) / 1000),
      medium: 'digital',
      via: 'hearth',
    },
  }])
  return { ok: true, externalId }
}
