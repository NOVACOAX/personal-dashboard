import type { PickedRange } from '~~/shared/ranges'
import { CODING_FIRST_DAY } from '~~/shared/ranges'
import { rangePhrase } from './range'

/** The API query for a range: a preset by name (the server knows what "All" covers), a custom range as days. */
export const codingQuery = (r: PickedRange): Record<string, string> => ('preset' in r ? { range: r.preset } : { from: r.from, to: r.to })

/** The range after a duration: "4 h over the last 7 days", "4 h today", "4 h since 28 Jan 2026". */
export function codingPhrase(r: PickedRange): string {
  const p = rangePhrase(r, CODING_FIRST_DAY)
  return p.startsWith('the ') ? `over ${p}` : p
}

/** Coding's two pages, as tabs. */
export const CODING_PAGES = [{ id: 'overview', label: 'Overview', to: '/coding' }, { id: 'insights', label: 'Insights', to: '/coding/insights' }]


/** Seconds as '4 h 12 m' / '48 m'. */
export const fmtSec = (sec: number) => fmtMinutes(sec / 60)

const compactFmt = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
export const compact = (n: number) => compactFmt.format(n)
export const usd = (n: number) => `$${n.toFixed(2)}`

/** A project's page, its name encoded once (names may hold spaces or slashes). */
export function projectPath(name: string, query: Record<string, string> = {}): string {
  const qs = new URLSearchParams(query).toString()
  return `/coding/projects/${encodeURIComponent(name)}${qs ? `?${qs}` : ''}`
}
