import type { Db } from '../../db/client'
import { type EventRow, listEvents } from '../../events/store'
import { addDays, localDate, startOfLocalDay } from '../../lib/dates'
import { aiTotalsOf } from './summaries'
import type { AiTotals } from '../../../shared/types/coding'

export type CodingSpan = { date: string; project: string; seconds: number; start: Date; end: Date; ai: AiTotals; data: Record<string, unknown> }

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)

export function spanOf(e: EventRow): CodingSpan {
  const data = e.data as Record<string, unknown>
  const end = e.endAt ?? e.startAt
  return {
    date: localDate(e.startAt),
    project: str(data.project) ?? 'Unknown project',
    seconds: Math.max(0, (end.getTime() - e.startAt.getTime()) / 1000),
    start: e.startAt,
    end,
    ai: aiTotalsOf(data),
    data,
  }
}

/** `wakatime/coding` duration events starting on local days `from`..`to`, each on the day it starts. */
export async function codingSpans(db: Db, from: string, to: string): Promise<CodingSpan[]> {
  const win = { from: startOfLocalDay(from), to: startOfLocalDay(addDays(to, 1)) }
  const rows = await listEvents(db, { ...win, sources: ['wakatime'] })
  return rows.filter(e => e.kind === 'coding' && e.startAt >= win.from && e.startAt < win.to).map(spanOf)
}
