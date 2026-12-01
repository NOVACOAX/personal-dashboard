import { ago } from './text'
import type { Rule } from './types'

/** Walk (spec §5.2): a confirmed sitting spell of `sittingMin` or more. Never on stale phone data. */
export const walk: Rule = (c) => {
  const s = c.sitting
  if (!s?.confirmed || s.minutes < c.settings.walk.sittingMin) return null
  return {
    kind: 'walk',
    title: 'Walk',
    message: `Sitting ${ago(s.minutes)}. Time for a walk?`,
    buttons: ['snooze'],
    snoozeMin: c.settings.walk.snoozeMin,
    data: { sittingMin: s.minutes, since: s.since.toISOString() },
  }
}
