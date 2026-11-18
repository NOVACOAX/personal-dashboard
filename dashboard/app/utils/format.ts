export type Better = 'more' | 'less' | 'neutral'
export type DeltaClass = 'up' | 'down' | 'flat'

// Day boundaries and clock times are Nairobi time everywhere (same zone as server/lib/dates.ts HOME_TZ).
const HOME_TZ = 'Africa/Nairobi'

/** Whole minutes as '4 h 12 m', '48 m' or '0 m'. */
export function fmtMinutes(min: number): string {
  const total = Math.max(0, Math.round(min))
  const h = Math.floor(total / 60)
  const m = total % 60
  return h > 0 ? `${h} h ${m} m` : `${m} m`
}

const clock = new Intl.DateTimeFormat('en-GB', { timeZone: HOME_TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** An ISO instant as 'HH:MM' in Nairobi time. */
export function fmtClock(iso: string): string {
  return clock.format(new Date(iso))
}

/** Change against a base, rounded to a whole percent, coloured by which direction is better. */
export function delta(current: number, base: number, better: Better): { text: string; cls: DeltaClass } {
  if (base === 0) return { text: '–', cls: 'flat' }
  const pct = Math.round(((current - base) / Math.abs(base)) * 100)
  if (pct === 0) return { text: '0%', cls: 'flat' }
  const text = `${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}%`
  if (better === 'neutral') return { text, cls: 'flat' }
  const good = better === 'more' ? pct > 0 : pct < 0
  return { text, cls: good ? 'up' : 'down' }
}
