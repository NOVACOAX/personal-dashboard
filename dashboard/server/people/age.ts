import { HOME_TZ, fromLocal, localDate, toLocal } from '../lib/dates'
import type { Birthday } from './fields'

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
const pad = (n: number) => String(n).padStart(2, '0')

/** The same month and day in `year`; 29 Feb is 1 Mar in other years. */
function onYear(year: number, month: number, day: number): [number, number] {
  return month === 2 && day === 29 && !isLeap(year) ? [3, 1] : [month, day]
}

/**
 * Age (spec §8): from a birthday with a year (by the local date in `tz`), else a typed age that goes up by one at
 * each anniversary of the moment it was typed (same local date and time; 29 Feb rolls to 1 Mar), shown as "about".
 */
export function ageOf(
  input: { birthday?: Birthday | null; ageTyped?: number | null; ageTypedAt?: Date | null },
  now: Date,
  tz = HOME_TZ,
): { age: number; approx: boolean } | null {
  const b = input.birthday
  if (b?.year) {
    const [y, m, d] = localDate(now, tz).split('-').map(Number)
    const [bm, bd] = onYear(y, b.month, b.day)
    return { age: y - b.year - (m < bm || (m === bm && d < bd) ? 1 : 0), approx: false }
  }
  if (input.ageTyped == null || !input.ageTypedAt) return null
  const wall = toLocal(input.ageTypedAt, tz) // "YYYY-MM-DD HH:mm:ss"
  const [ty, tm, td] = wall.slice(0, 10).split('-').map(Number)
  const time = wall.slice(11)
  const anniversary = (k: number) => {
    const [m, d] = onYear(ty + k, tm, td)
    return fromLocal(`${ty + k}-${pad(m)}-${pad(d)}T${time}`, tz)
  }
  let k = Math.max(0, Number(localDate(now, tz).slice(0, 4)) - ty)
  while (k > 0 && anniversary(k) > now) k--
  return { age: input.ageTyped + k, approx: true }
}
