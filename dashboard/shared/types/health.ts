/** The web's health summary (stage 2 build 6): from the phones' Health Connect / Apple Health uploads. */

export interface HealthDay {
  date: string
  /** Counted once across both phones (spec §7.3); null on days before any step data. */
  steps: number | null
  /** The minutes each phone won, by device id; only devices that sent steps that day. */
  stepsByDevice: Record<string, number>
  /** Per hour the higher phone (never the sum), added up over the day; null when no phone sent any. */
  distanceKm: number | null
  activeKcal: number | null
  /** The day's newest sample, any phone; null when there was none. */
  restingHr: number | null
  hrvMs: number | null
  /** Over that day's per-minute heart-rate buckets; null when there were none. */
  hrMin: number | null
  hrAvg: number | null
  hrMax: number | null
  /** openGym's weigh-in first, a phone's on a day without one (spec §7.6). */
  weightKg: number | null
  weightFrom: 'opengym' | 'phone' | null
}

export interface HealthSummary {
  from: string
  to: string
  days: HealthDay[]
  /** Steps in each local hour (0–23) of today, as the day's steps count them. */
  todayByHour: number[]
  /** The phones that sent steps in the range, with their names from Settings → Devices. */
  devices: { id: string; name: string }[]
}
