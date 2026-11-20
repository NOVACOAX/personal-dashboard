import type { CodingRangeKey } from '~~/shared/types/coding'

export const CODING_RANGES: { id: CodingRangeKey; label: string; phrase: string }[] = [
  { id: 'today', label: 'Today', phrase: 'today' },
  { id: '7d', label: '7 days', phrase: 'over the last 7 days' },
  { id: '30d', label: '30 days', phrase: 'over the last 30 days' },
  { id: 'year', label: 'This year', phrase: 'this year' },
  { id: 'all', label: 'All', phrase: 'since 28 January 2026' },
]

/** Coding's two pages, as tabs. */
export const CODING_PAGES = [{ id: 'overview', label: 'Overview', to: '/coding' }, { id: 'insights', label: 'Insights', to: '/coding/insights' }]

export const codingRangeOf = (v: unknown): CodingRangeKey => (CODING_RANGES.some(r => r.id === v) ? v as CodingRangeKey : '7d')

/** Seconds as '4 h 12 m' / '48 m'. */
export const fmtSec = (sec: number) => fmtMinutes(sec / 60)

const compactFmt = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
export const compact = (n: number) => compactFmt.format(n)
export const usd = (n: number) => `$${n.toFixed(2)}`

/** A project's page, its name encoded once (names may hold spaces or slashes). */
export const projectPath = (name: string, range?: string) => `/coding/projects/${encodeURIComponent(name)}${range ? `?range=${range}` : ''}`
