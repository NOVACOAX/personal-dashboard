import { fromLocal, localDate } from '../../lib/dates'
import { minutesSince, sentOf } from './text'
import type { Rule } from './types'

/**
 * Reading (spec §5.4): from `reading.at` until wind-down, while the Reading habit isn't met and the owner isn't reading.
 * At most two a day, the second at least an hour after the first.
 */
export const reading: Rule = (c) => {
  const { minutes, goalMin, now: readingNow } = c.reading
  if (readingNow || minutes >= goalMin) return null
  const from = fromLocal(`${localDate(c.now)}T${c.settings.reading.at}:00`)
  if (c.now < from || c.now >= c.night.windDown) return null
  const before = sentOf(c, 'reading')
  if (before.length >= 2) return null
  if (before.length && minutesSince(before[before.length - 1]!.sentAt, c.now) < 60) return null
  const read = Math.floor(minutes)
  return { kind: 'reading', title: 'Reading', message: `${read} of ${goalMin} min read today.`, buttons: [], data: { minutes: read, goalMin } }
}
