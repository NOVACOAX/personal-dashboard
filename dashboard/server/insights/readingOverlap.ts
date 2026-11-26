import type { EventRow } from '../events/store'

/**
 * Reading counted once (build 5 spec §3.4). Hearth logs every reading session it shows (`source 'hearth'`), and while
 * online Kavita also makes its own session of the same minutes (`source 'kavita'`). Kavita's sessions win: of a
 * Hearth session, only the time no Kavita session of the same series covers is counted — offline reading, or the
 * minutes after Kavita closed a session. Paper-book timer sessions (`'book'`) are never trimmed.
 */
export type OverlapItem = { source: string; start: Date; end: Date | null; seriesId: number | null }

const ms = (d: Date) => d.getTime()

/** `items` with each Hearth item replaced by its parts not covered by a Kavita item of the same series (zero or more). */
export function withoutKavitaOverlap<T extends OverlapItem>(items: T[], split: (item: T, start: Date, end: Date) => T): T[] {
  const kavita = new Map<number, [number, number][]>()
  for (const k of items) {
    if (k.source !== 'kavita' || k.seriesId === null || !k.end || ms(k.end) <= ms(k.start)) continue
    kavita.set(k.seriesId, [...(kavita.get(k.seriesId) ?? []), [ms(k.start), ms(k.end)]])
  }
  for (const list of kavita.values()) list.sort((a, b) => a[0] - b[0])

  const out: T[] = []
  for (const it of items) {
    const covers = it.source === 'hearth' && it.seriesId !== null && it.end ? kavita.get(it.seriesId) : undefined
    if (!covers || !it.end) {
      out.push(it)
      continue
    }
    const parts: [number, number][] = []
    let from = ms(it.start)
    const to = ms(it.end)
    for (const [ks, ke] of covers) {
      if (ke <= from || ks >= to) continue
      if (ks > from) parts.push([from, ks])
      from = Math.max(from, ke)
      if (from >= to) break
    }
    if (from < to) parts.push([from, to])
    if (parts.length === 1 && parts[0]![0] === ms(it.start) && parts[0]![1] === to) out.push(it)
    else for (const [s, e] of parts) out.push(split(it, new Date(s), new Date(e)))
  }
  return out
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0)
const seriesOf = (e: EventRow): number | null => {
  const v = (e.data as Record<string, unknown>).seriesId
  return typeof v === 'number' ? v : typeof v === 'string' && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null
}

/**
 * A part of a Hearth reading event, as an event: the same row with its times cut and its minutes, pages and words
 * prorated, so every count downstream reads it like any other reading event.
 */
export function partOfReadingEvent(e: EventRow, start: Date, end: Date): EventRow {
  const whole = Math.max(1, ms(e.endAt ?? e.startAt) - ms(e.startAt))
  const share = (ms(end) - ms(start)) / whole
  const d = e.data as Record<string, unknown>
  return {
    ...e,
    startAt: start,
    endAt: end,
    data: {
      ...d,
      durationSec: Math.round((ms(end) - ms(start)) / 1000),
      pagesRead: Math.round(num(d.pagesRead) * share),
      ...(d.wordsRead !== undefined ? { wordsRead: Math.round(num(d.wordsRead) * share) } : {}),
    },
  }
}

/** The day's or range's events with Hearth reading counted once next to Kavita's (for the timeline lanes). */
export function readingEventsCountedOnce(events: EventRow[]): EventRow[] {
  if (!events.some(e => e.source === 'hearth' && e.kind === 'reading')) return events
  const items = events.map(e => ({
    source: e.kind === 'reading' ? e.source : `other:${e.source}`,
    start: e.startAt, end: e.endAt, seriesId: e.kind === 'reading' ? seriesOf(e) : null, e,
  }))
  return withoutKavitaOverlap(items, (it, s, end) => ({ ...it, start: s, end, e: partOfReadingEvent(it.e, s, end) })).map(it => it.e)
}
