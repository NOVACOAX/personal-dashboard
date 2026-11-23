// Shapes follow openGym v1.4.5: workouts as read by mcp/src/tools.js (`entryView`, `list_workouts`),
// weigh-ins as stored in state-<uid>.json `bodyweight[]` ({ d, w, t, ins: [{ id, at, w, t }] }).
import type { NewEvent } from '../../events/store'
import { fromLocal } from '../../lib/dates'

/** Built-in exercise id → [name, body part, category], extracted from openGym's catalogue at build time. */
export type ExerciseCatalogue = Record<string, [string, string, string]>

type Set = { done?: boolean; w?: number; r?: number; sec?: number; min?: number; speed?: number }
type Entry = { id: string; target?: { sets?: number }; sets?: Set[] }
export type OGWorkout = {
  id?: string; d: string; name?: string; routineId?: string; start?: number; end?: number
  bw?: number; gym?: { name?: string } | null; prs?: unknown[]; entries?: Entry[]
}
export type OGWeighDay = { d: string; w: number; t?: number; ins?: { id: string; at?: string; w: number; t: number }[] }
export type OGState = {
  unit?: string; _rev?: number; bodyweight?: OGWeighDay[]; workouts?: OGWorkout[]
  customEx?: { id: string; n?: string; bp?: string }[]; exShownName?: Record<string, string>
  /** The training plan: routines, the weekday plan keyed by JS getDay() (0 = Sunday) holding one id or a list, and a rotation. */
  routines?: { id: string; name?: string }[]
  week?: Record<string, string | string[] | null>
  scheduleMode?: string | null
  rotation?: unknown
}

export function weighInsToEvents(days: OGWeighDay[], unit: string): NewEvent[] {
  return days.flatMap((day) => {
    const readings = day.ins?.length ? day.ins.map(i => ({ id: i.id, w: i.w, t: i.t })) : [{ id: `day:${day.d}`, w: day.w, t: day.t ?? fromLocal(`${day.d}T08:00:00`).getTime() }]
    return readings.map(r => ({
      source: 'opengym',
      kind: 'weigh-in',
      startAt: new Date(r.t),
      externalId: `bw:${r.id}`,
      data: { weight: r.w, unit },
    }))
  })
}

function exerciseInfo(id: string, state: OGState, catalogue: ExerciseCatalogue) {
  const custom = state.customEx?.find(c => c.id === id)
  const builtin = catalogue[id]
  return {
    name: state.exShownName?.[id] ?? custom?.n ?? builtin?.[0] ?? id,
    bodyPart: custom?.bp ?? builtin?.[1] ?? null,
    category: builtin?.[2] ?? null,
  }
}

/**
 * One event per finished workout. Volume is the simple sum of weight × reps over done sets
 * (openGym's own figure also adjusts for warm-ups and one-sided sets).
 */
export function workoutsToEvents(workouts: OGWorkout[], state: OGState, catalogue: ExerciseCatalogue): NewEvent[] {
  const unit = state.unit ?? 'kg'
  return workouts.map((w) => {
    const entries = w.entries ?? []
    const sets = entries.flatMap(e => e.sets ?? [])
    const done = sets.filter(s => s.done)
    const startAt = w.start ? new Date(w.start) : fromLocal(`${w.d}T12:00:00`)
    return {
      source: 'opengym',
      kind: 'workout',
      startAt,
      endAt: w.end ? new Date(w.end) : null,
      externalId: `w:${w.id ?? w.d}`,
      data: {
        name: w.name ?? null,
        routineId: w.routineId ?? null,
        gym: w.gym?.name?.trim() || null,
        bodyweight: w.bw ?? null,
        unit,
        durationSec: w.start && w.end ? Math.round((w.end - w.start) / 1000) : null,
        setsDone: done.length,
        setsPlanned: sets.length,
        volume: done.reduce((v, s) => v + (Number(s.w) || 0) * (Number(s.r) || 0), 0),
        prs: w.prs?.length ?? 0,
        exercises: entries.map(e => ({
          id: e.id,
          ...exerciseInfo(e.id, state, catalogue),
          sets: (e.sets ?? []).map(s => ({ done: !!s.done, w: Number(s.w) || 0, r: Number(s.r) || 0, sec: Number(s.sec) || 0, min: Number(s.min) || 0, speed: Number(s.speed) || 0 })),
        })),
      },
    }
  })
}
