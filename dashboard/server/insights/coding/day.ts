import type { Db } from '../../db/client'
import { listEvents } from '../../events/store'
import { addDays } from '../../lib/dates'
import { getSnapshot } from '../../snapshots/store'
import { dayWindow } from '../window'
import { codingColors, dayTotals, projectSecondsByDay } from './overview'
import { codingSpans } from './events'
import { datesBetween } from './range'
import { readDaySummaries } from './summaries'
import type { CodingDay, CodingRow } from '../../../shared/types/coding'

const MIN = 60_000

type Piece = { name: string; start: number; end: number } // ms, already inside the day

/** Rows of merged spans (minutes since local midnight) per name, busiest first. */
function rows(pieces: Piece[], dayStart: number, slots: Record<string, number | null>): CodingRow[] {
  const by = new Map<string, Piece[]>()
  for (const p of pieces) {
    if (p.end <= p.start) continue
    const l = by.get(p.name) ?? []
    l.push(p)
    by.set(p.name, l)
  }
  return [...by.entries()].map(([name, list]) => {
    const spans: [number, number][] = []
    for (const p of [...list].sort((a, b) => a.start - b.start)) {
      const s = Math.floor((p.start - dayStart) / MIN)
      const e = Math.ceil((p.end - dayStart) / MIN)
      const last = spans[spans.length - 1]
      if (last && s <= last[1]) last[1] = Math.max(last[1], e)
      else spans.push([s, e])
    }
    const seconds = list.reduce((n, p) => n + (p.end - p.start) / 1000, 0)
    return { name, seconds, spans, slot: slots[name] ?? null }
  }).sort((a, b) => b.seconds - a.seconds || a.name.localeCompare(b.name))
}

/**
 * One day of coding, WakaTime style: time per project and per language as rows of spans. Languages come
 * from the `durations-language` snapshot and are null until the extras job has saved it for the day.
 */
export async function buildCodingDay(db: Db, date: string): Promise<CodingDay> {
  const { from, to } = dayWindow(date)
  const dayStart = from.getTime()
  const clipTo = (s: number, e: number) => [Math.max(s, dayStart), Math.min(e, to.getTime())] as const

  const prevFrom = addDays(date, -7)
  const prevTo = addDays(date, -1)
  const [events, langSnap, prevSums, prevSpans] = await Promise.all([
    listEvents(db, { from, to, sources: ['wakatime'] }),
    getSnapshot<{ data?: { time: number; duration: number; language?: string }[] }>(db, 'wakatime', 'durations-language', date),
    readDaySummaries(db, prevFrom, prevTo),
    codingSpans(db, prevFrom, prevTo),
  ])

  const projectPieces: Piece[] = events.filter(e => e.kind === 'coding').map((e) => {
    const [s, en] = clipTo(e.startAt.getTime(), (e.endAt ?? e.startAt).getTime())
    const project = (e.data as Record<string, unknown>).project
    return { name: typeof project === 'string' && project ? project : 'Unknown project', start: s, end: en }
  })
  const langPieces: Piece[] | null = langSnap
    ? (Array.isArray(langSnap.data?.data) ? langSnap.data.data : []).map((d) => {
        const [s, en] = clipTo(d.time * 1000, (d.time + d.duration) * 1000)
        return { name: d.language || 'Other', start: s, end: en }
      })
    : null

  const prevDates = datesBetween(prevFrom, prevTo)
  const prevTotals = dayTotals(prevDates, prevSums, projectSecondsByDay(prevDates, prevSums, prevSpans))

  const projectNames = [...new Set(projectPieces.map(p => p.name))]
  const langNames = [...new Set((langPieces ?? []).map(p => p.name))]
  const colors = await codingColors(db, date, projectNames, langNames)
  const projects = rows(projectPieces, dayStart, colors.projects)
  return {
    totalSec: projects.reduce((n, p) => n + p.seconds, 0),
    avg7Sec: [...prevTotals.values()].reduce((a, b) => a + b, 0) / 7,
    projects,
    languages: langPieces ? rows(langPieces, dayStart, colors.languages) : null,
  }
}
