import type { Better } from './format'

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
