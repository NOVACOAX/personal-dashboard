import { clock, sentOf } from './text'
import type { Rule } from './types'

/** Wind-down (spec §5.6): once, from wind-down until bed. Says why when an early start moved the night. */
export const windDown: Rule = (c) => {
  const { windDown: from, bed, early } = c.night
  if (c.now < from || c.now >= bed || sentOf(c, 'windDown').some(s => s.sentAt >= from)) return null
  const message = early ? `Bed at ${clock(bed)}. Early start: ${clock(early.start)} ${early.title}.` : `Bed at ${clock(bed)}. Time to wind down.`
  return { kind: 'windDown', title: 'Wind down', message, buttons: [], data: { bed: clock(bed), early: early ? { start: clock(early.start), title: early.title } : null } }
}

/** After bedtime: once, from `afterBedMin` after bed until wake, while a device is still in use. */
export const afterBed: Rule = (c) => {
  const { afterBed: from, wake } = c.night
  if (c.now < from || c.now >= wake || !c.anyUseWithin5Min || sentOf(c, 'afterBed').some(s => s.sentAt >= from)) return null
  return { kind: 'afterBed', title: 'Sleep', message: `It's ${clock(c.now)}. Time to sleep.`, buttons: [], data: { bed: clock(c.night.bed) } }
}
