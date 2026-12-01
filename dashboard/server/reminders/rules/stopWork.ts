import { clock, minutesSince, sentOf } from './text'
import type { Rule } from './types'

/**
 * Stop work (spec §5.5): at the (shifted) stop-work time, if WakaTime shows coding in the last 15 min. One follow-up
 * 30 min after the first if coding goes on.
 */
export const stopWork: Rule = (c) => {
  if (c.now < c.night.stopWork || !c.codingLastAt || minutesSince(c.codingLastAt, c.now) > 15) return null
  const before = sentOf(c, 'stopWork').filter(s => s.sentAt >= c.night.stopWork)
  if (before.length >= 2) return null
  if (before.length && minutesSince(before[0]!.sentAt, c.now) < 30) return null
  const at = before.length ? c.now : c.night.stopWork
  return { kind: 'stopWork', title: 'Stop work', message: `It's ${clock(at)}. Time to wrap up.`, buttons: [], data: { stopWork: clock(c.night.stopWork), followUp: before.length > 0 } }
}
