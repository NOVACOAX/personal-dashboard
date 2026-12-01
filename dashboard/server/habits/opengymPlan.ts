import { type OGState } from '../sources/opengym/map'
import { OPENGYM_DIR, listStateFiles, readState } from '../sources/opengym/read'

/** The user's openGym training plan as the Workouts habit needs it: planned weekdays (1 = Mon … 7 = Sun), or N a week. */
export type WorkoutPlan = { weekdays: number[] } | { perWeek: number }

/**
 * The plan in one openGym state: the weekday plan (`week`, keyed by JS getDay(), each day one routine id or a list;
 * ids of deleted routines don't count), else a rotation as N sessions a week; null when every day is rest.
 */
export function parsePlan(state: OGState): WorkoutPlan | null {
  const ids = new Set((state.routines ?? []).map(r => r.id))
  const weekdays = Object.entries(state.week ?? {})
    .filter(([, v]) => ([] as (string | null)[]).concat(v ?? []).some(id => id !== null && ids.has(id)))
    .map(([d]) => (Number(d) === 0 ? 7 : Number(d)))
    .filter(d => d >= 1 && d <= 7)
    .sort((a, b) => a - b)
  if (weekdays.length) return { weekdays }
  const r = state.rotation as { sequence?: unknown; ids?: unknown } | unknown[] | null | undefined
  const seq = Array.isArray(r) ? r : Array.isArray(r?.sequence) ? r.sequence : Array.isArray(r?.ids) ? r.ids : null
  if (seq?.length) {
    const sessions = seq.filter(x => typeof x === 'string' && x !== 'rest').length
    if (sessions) return { perWeek: Math.min(7, Math.max(1, Math.round(sessions * 7 / seq.length))) }
  }
  return null
}

/** The routines planned on each weekday (1 = Mon … 7 = Sun), by name in plan order; ids of deleted routines don't count. */
export function weekRoutineNames(state: OGState): Record<number, string[]> {
  const byId = new Map((state.routines ?? []).map(r => [r.id, (typeof r.name === 'string' && r.name.trim()) || 'Workout']))
  const out: Record<number, string[]> = {}
  for (const [d, v] of Object.entries(state.week ?? {})) {
    const day = Number(d) === 0 ? 7 : Number(d)
    const names = ([] as (string | null)[]).concat(v ?? []).flatMap(id => (id !== null && byId.has(id) ? [byId.get(id)!] : []))
    if (day >= 1 && day <= 7 && names.length) out[day] = names
  }
  return out
}

/** The first plan found in the openGym state files, with that file's routine names per weekday. */
export async function readPlanDetail(dir = OPENGYM_DIR()): Promise<{ plan: WorkoutPlan | null; names: Record<number, string[]> }> {
  for (const f of await listStateFiles(dir)) {
    try {
      const state = await readState(dir, f)
      const plan = parsePlan(state)
      if (plan) return { plan, names: weekRoutineNames(state) }
    } catch { /* a half-written state file: try the others, and the next call */ }
  }
  return { plan: null, names: {} }
}

/** The first plan found in the openGym state files; null when there's none (or no openGym data at all). */
export async function readPlan(dir = OPENGYM_DIR()): Promise<WorkoutPlan | null> {
  return (await readPlanDetail(dir)).plan
}
