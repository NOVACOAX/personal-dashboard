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

/** The first plan found in the openGym state files; null when there's none (or no openGym data at all). */
export async function readPlan(dir = OPENGYM_DIR()): Promise<WorkoutPlan | null> {
  for (const f of await listStateFiles(dir)) {
    try {
      const plan = parsePlan(await readState(dir, f))
      if (plan) return plan
    } catch { /* a half-written state file: try the others, and the next call */ }
  }
  return null
}
