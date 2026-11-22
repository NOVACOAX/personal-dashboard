export const HOME_TZ = 'Africa/Nairobi'

// Building an Intl.DateTimeFormat is slow; summaries call these for tens of thousands of events, so keep one per zone.
const dateFormats = new Map<string, Intl.DateTimeFormat>()
const partFormats = new Map<string, Intl.DateTimeFormat>()
function cached(map: Map<string, Intl.DateTimeFormat>, tz: string, make: () => Intl.DateTimeFormat): Intl.DateTimeFormat {
  let f = map.get(tz)
  if (!f) {
    f = make()
    map.set(tz, f)
  }
  return f
}

/** Calendar date (YYYY-MM-DD) of an instant in the given time zone. */
export function localDate(d: Date, tz = HOME_TZ): string {
  return cached(dateFormats, tz, () => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })).format(d)
}

/** Offset of `tz` from UTC at instant `d`, in minutes (Nairobi: +180). */
export function tzOffsetMinutes(d: Date, tz = HOME_TZ): number {
  const parts = Object.fromEntries(cached(partFormats, tz, () => new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  })).formatToParts(d).map(p => [p.type, p.value]))
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second)
  return Math.round((asUtc - Math.floor(d.getTime() / 1000) * 1000) / 60_000)
}

/**
 * A wall-clock time with no zone ("2026-11-17 20:00:00.0000000" or "2026-11-17T20:00") read as local time in `tz`.
 */
export function fromLocal(wallClock: string, tz = HOME_TZ): Date {
  const iso = wallClock.trim().replace(' ', 'T').replace(/(\.\d{3})\d+$/, '$1')
  const naive = new Date(`${iso}Z`)
  if (Number.isNaN(naive.getTime())) throw new Error(`unreadable local time: ${wallClock}`)
  return new Date(naive.getTime() - tzOffsetMinutes(naive, tz) * 60_000)
}

/** An instant as a wall-clock time in `tz` ("2026-11-17 20:00:00"), the reverse of `fromLocal`. */
export function toLocal(d: Date, tz = HOME_TZ): string {
  return new Date(d.getTime() + tzOffsetMinutes(d, tz) * 60_000).toISOString().slice(0, 19).replace('T', ' ')
}

/** Midnight at the start of a YYYY-MM-DD day in `tz`. */
export const startOfLocalDay = (date: string, tz = HOME_TZ) => fromLocal(`${date}T00:00:00`, tz)

/** Add whole days to a YYYY-MM-DD date. */
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
