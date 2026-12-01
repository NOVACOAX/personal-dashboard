import { MIN, ago, minutesSince } from './text'
import type { Rule } from './types'

/**
 * Water (spec §5.1): behind pace toward the goal, spread evenly from wake to an hour before bed, and no glass for
 * `gapMin` (counted from wake when none today). Stops once the goal is met.
 */
export const water: Rule = (c) => {
  const { glasses, goal, lastAt } = c.water
  if (goal <= 0 || glasses >= goal) return null
  const start = c.dayStart.getTime()
  const end = c.night.bed.getTime() - 60 * MIN
  if (end <= start) return null
  const elapsed = Math.min(Math.max(c.now.getTime() - start, 0), end - start)
  const expected = Math.floor(goal * elapsed / (end - start))
  if (glasses >= expected) return null
  const last = lastAt && lastAt > c.dayStart ? lastAt : null
  const since = minutesSince(last ?? c.dayStart, c.now)
  if (since < c.settings.water.gapMin) return null
  return {
    kind: 'water',
    title: 'Water',
    message: last ? `${glasses} of ${goal} glasses, last one ${ago(since)} ago.` : `${glasses} of ${goal} glasses today.`,
    buttons: ['glass', 'snooze'],
    snoozeMin: c.settings.water.snoozeMin,
    data: { glasses, goal, expected, lastAgoMin: last ? Math.round(since) : null },
  }
}
