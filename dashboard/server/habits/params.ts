import { z } from 'zod'
import { YmdDay } from '../insights/window'

const ClientId = z.string().trim().min(1).max(100)
const Name = z.string().trim().min(1).max(60)
const Icon = z.string().regex(/^[a-z0-9_]{1,40}$/, 'a Material Symbols name')

export const Schedule = z.discriminatedUnion('type', [
  z.object({ type: z.literal('daily') }),
  z.object({ type: z.literal('weekdays'), days: z.array(z.number().int().min(1).max(7)).min(1).max(7).transform(d => [...new Set(d)].sort((a, b) => a - b)) }),
  z.object({ type: z.literal('perWeek'), n: z.number().int().min(1).max(7) }),
])

export const IdParam = z.object({ id: z.coerce.number().int().positive() })
export const TodayQuery = z.object({ date: YmdDay.optional() })
export const HistoryQuery = z.object({ from: YmdDay.optional(), to: YmdDay.optional(), date: YmdDay.optional() })

export const LogBody = z.object({
  clientId: ClientId,
  habitKey: z.enum(['water', 'plants']).optional(),
  habitId: z.number().int().positive().optional(),
  at: z.iso.datetime({ offset: true }),
  utcOffsetMin: z.number().int().min(-840).max(840).optional(),
  amount: z.number().positive().max(10_000).optional(),
  plantIds: z.array(z.number().int().positive()).max(100).optional(),
}).refine(b => (b.habitKey === undefined) !== (b.habitId === undefined), 'give habitKey or habitId')

export const UndoBody = z.object({ clientId: ClientId.optional(), target: ClientId })

export const GoalBody = z.object({
  clientId: ClientId.optional(),
  target: z.number().positive().max(1_000_000),
  glassMl: z.number().int().min(50).max(2000).optional(),
  fromDate: YmdDay.optional(),
})

export const NewHabit = z.object({ clientId: ClientId, name: Name, icon: Icon, schedule: Schedule, target: z.number().int().min(1).max(100).optional() })
export const HabitPatch = z.object({ clientId: ClientId.optional(), name: Name.optional(), icon: Icon.optional(), schedule: Schedule.optional(), position: z.number().int().min(0).max(1000).optional() })

export const NewPlant = z.object({ clientId: ClientId.optional(), name: Name, everyDays: z.number().int().min(1).max(365) })
export const PlantPatch = z.object({ clientId: ClientId.optional(), name: Name.optional(), everyDays: z.number().int().min(1).max(365).optional() })
