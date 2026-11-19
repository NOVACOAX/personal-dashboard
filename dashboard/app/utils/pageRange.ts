import { shiftDate, todayLocal } from './dates'
import type { Better } from './format'

// The range picker on the source pages (Music, Watching, Reading, Screen time, Workouts): kept in the
// address as ?range=, 30 days by default. The server caps a range at 400 days, so there is no "All".
export type PageRangeKey = 'today' | '7d' | '30d' | 'year'

export const PAGE_RANGES: { id: PageRangeKey; label: string; phrase: string }[] = [
  { id: 'today', label: 'Today', phrase: 'today' },
  { id: '7d', label: '7 days', phrase: 'the last 7 days' },
  { id: '30d', label: '30 days', phrase: 'the last 30 days' },
  { id: 'year', label: 'This year', phrase: 'this year' },
]

export const pageRangeOf = (v: unknown): PageRangeKey => (PAGE_RANGES.some(r => r.id === v) ? v as PageRangeKey : '30d')

/** The range's first and last day (both included), Nairobi dates. */
export function pageRangeDates(key: PageRangeKey, today: string = todayLocal()): { from: string; to: string; days: number } {
  const from = key === 'today' ? today : key === '7d' ? shiftDate(today, -6) : key === '30d' ? shiftDate(today, -29) : `${today.slice(0, 4)}-01-01`
  const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
  return { from, to: today, days }
}

/** "compared with the 30 days before" */
export const comparedPhrase = (days: number) => (days === 1 ? 'compared with the day before' : `compared with the ${days} days before`)

/** Rank movement for a list row: 'new', '▲ 2', '▼ 1' or '–'. `up` is better. */
export function rankMove(rank: number, previousRank: number | null): { text: string; cls: 'up' | 'down' | 'flat' } {
  if (previousRank === null) return { text: 'new', cls: 'up' }
  const d = previousRank - rank
  return d > 0 ? { text: `▲ ${d}`, cls: 'up' } : d < 0 ? { text: `▼ ${-d}`, cls: 'down' } : { text: '–', cls: 'flat' }
}

/** Difference in points ('▲ 3 pts'), for shares. */
export function pointsDelta(current: number, base: number, better: Better): { text: string; cls: 'up' | 'down' | 'flat' } {
  const d = Math.round(current - base)
  if (d === 0) return { text: 'same', cls: 'flat' }
  const good = better === 'more' ? d > 0 : better === 'less' ? d < 0 : null
  return { text: `${d > 0 ? '▲' : '▼'} ${Math.abs(d)} pts`, cls: good === null ? 'flat' : good ? 'up' : 'down' }
}

/** Difference as a count ('▲ 6'). */
export function countDelta(current: number, base: number, better: Better): { text: string; cls: 'up' | 'down' | 'flat' } {
  const d = current - base
  if (d === 0) return { text: 'same', cls: 'flat' }
  const good = better === 'more' ? d > 0 : better === 'less' ? d < 0 : null
  return { text: `${d > 0 ? '▲' : '▼'} ${Math.abs(d).toLocaleString('en')}`, cls: good === null ? 'flat' : good ? 'up' : 'down' }
}

/** 3.85 minutes → '3:51' */
export function fmtMinSec(min: number): string {
  const s = Math.max(0, Math.round(min * 60))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** A book status in words. */
export function statusLabel(s: string): string {
  return ({ 'not-started': 'Not started', 'reading': 'Reading', 'finished': 'Finished', 'want': 'Want to read', 'stopped': 'Stopped' } as Record<string, string>)[s] ?? s
}
