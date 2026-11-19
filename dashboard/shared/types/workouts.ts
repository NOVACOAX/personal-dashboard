export type Compared<T> = { value: T; previous: T }

export type WorkoutRow = { at: string; name: string | null; exercises: string[]; setsDone: number; setsPlanned: number; minutes: number | null; volume: number; prs: number }

export type WorkoutsSummary = {
  tiles: {
    workouts: Compared<number>
    minutes: Compared<number>
    volumeKg: Compared<number>
    prs: Compared<number>
    /** The newest weigh-in by the period's end, and the change since the last one before the period. */
    weight: Compared<{ latest: number; change: number | null } | null>
  }
  /** The 13 weeks (91 days) up to the period's last day. */
  trainingDays: { date: string; volume: number }[]
  recent: WorkoutRow[]
  muscles: { category: string; sets: number }[]
  best: { exercise: string; best: string; then: string | null }[]
  /** Whether openGym has ever recorded a workout (for the empty state). */
  anyWorkouts: boolean
}

export type WeightSeries = { points: { at: string; weight: number }[]; avg7: { date: string; weight: number }[]; unit: 'kg' }
