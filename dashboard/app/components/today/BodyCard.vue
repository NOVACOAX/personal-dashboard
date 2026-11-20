<script setup lang="ts">
import type { TodayView } from '~~/shared/types/insights'

const props = defineProps<{ today: TodayView | null; failed: boolean }>()
const body = computed(() => props.today?.body)

// A time on the viewed day shows as a clock time; an earlier one as its date.
const when = (iso: string) => (localDateOf(iso) === props.today?.date ? fmtClock(iso) : fmtShortDate(localDateOf(iso)))
const round1 = (n: number) => Math.round(n * 10) / 10
const change = computed(() => {
  const w = body.value?.lastWeighIn
  if (!w || w.change === null) return null
  const c = round1(w.change)
  return { text: c === 0 ? `0 ${w.unit}` : `${c > 0 ? '▲' : '▼'} ${Math.abs(c)} ${w.unit}`, cls: 'flat' as const }
})
const workoutNote = computed(() => {
  const w = body.value?.lastWorkout
  if (!w) return ''
  return [when(w.at), w.minutes !== null ? fmtMinutes(w.minutes) : '', w.volume > 0 ? `${Math.round(w.volume).toLocaleString('en-GB')} kg` : ''].filter(Boolean).join(' · ')
})
</script>

<template>
  <Card title="Workouts and weight" color="var(--c-workout)" more="openGym" to="/workouts">
    <LoadState :ready="!!today" :failed="failed" what="workouts and weight">
      <div v-if="body" class="pair">
        <div v-if="body.lastWeighIn" class="mini">
          <span class="lbl">Weigh-in · {{ when(body.lastWeighIn.at) }}</span>
          <span class="val">{{ round1(body.lastWeighIn.weight) }} {{ body.lastWeighIn.unit }}</span>
          <span v-if="change" class="note"><DeltaChip :text="change.text" :cls="change.cls" /> since the one before</span>
        </div>
        <EmptyState v-else class="pair-empty" title="No weigh-ins yet" text="Weigh-ins come from openGym." />
        <div v-if="body.lastWorkout" class="mini">
          <span class="lbl">Last workout</span>
          <span class="val">{{ body.lastWorkout.name ?? 'Workout' }}</span>
          <span class="note">{{ workoutNote }}</span>
        </div>
        <EmptyState v-else class="pair-empty" title="No workouts yet" text="Workouts come from openGym." />
      </div>
    </LoadState>
  </Card>
</template>

<style scoped>
.pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
.pair .pair-empty { padding: 10px 12px; }
/* the two small figures */
.mini { background: var(--panel2); border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.mini .lbl { color: var(--text-muted); font-size: 12px; }
.mini .val { font-size: 18px; font-weight: 600; }
.mini .note { font-size: 12px; color: var(--text-muted); }
</style>
