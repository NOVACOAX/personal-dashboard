import { doom40, doomLimit } from './doom'
import { reading } from './reading'
import { afterBed, windDown } from './sleep'
import { stopWork } from './stopWork'
import type { ReminderKind, Rule } from './types'
import { walk } from './walk'
import { water } from './water'

export * from './types'
export { ago, clock } from './text'

export const rules: Record<ReminderKind, Rule> = { water, walk, doom40, doomLimit, reading, stopWork, windDown, afterBed }
export const RULES: Rule[] = Object.values(rules)
