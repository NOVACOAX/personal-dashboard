import { ago, sentOf } from './text'
import type { Rule } from './types'

/** Doom-scroll warning (spec §5.3): once a day at `warnMin`, unless the limit is already reached. */
export const doom40: Rule = (c) => {
  const { minutes, limitMin } = c.doom
  if (limitMin <= 0 || minutes < c.settings.doom.warnMin || minutes >= limitMin || sentOf(c, 'doom40').length) return null
  return { kind: 'doom40', title: 'Doom-scrolling', message: `Doom-scrolling ${ago(Math.floor(minutes))} today.`, buttons: [], data: { minutes: Math.floor(minutes), limitMin } }
}

/** Once a day at the limit (the Doom-scrolling habit's goal). */
export const doomLimit: Rule = (c) => {
  const { minutes, limitMin } = c.doom
  // No limit (the Doom-scrolling habit is archived): no doom reminders.
  if (limitMin <= 0 || minutes < limitMin || sentOf(c, 'doomLimit').length) return null
  return { kind: 'doomLimit', title: 'Doom-scrolling', message: `Doom-scrolling ${ago(limitMin)} today, your limit.`, buttons: [], data: { minutes: Math.floor(minutes), limitMin } }
}
