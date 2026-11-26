<script setup lang="ts">
import { Plus } from 'lucide-vue-next'
import type { HabitHistory } from '~~/shared/types/habits'
import type { HealthSummary } from '~~/shared/types/health'

// Habits and health (spec §5, §7.6; build 6). The dashboard keeps the score: this page shows its answers, the same
// ones Hearth shows, and every tap posts and then shows the new answer. Today's cards always show today; the
// calendars and health charts follow the range picker.
useHead({ title: 'Habits' })
const route = useRoute()
const router = useRouter()
const { today, failed, busy, changes, refresh, tap, undo } = useHabits()
const { range, dates, phrase, key: rangeK, presets, set: setRange } = usePageRange('habits')

onMounted(refresh)

const habits = computed(() => today.value?.habits ?? [])
const plants = computed(() => today.value?.plants ?? [])
const plantsHabit = computed(() => habits.value.find(h => h.kind === 'plants'))
const date = computed(() => today.value?.date ?? todayLocal())

// Every habit's days over the range, for the calendar card and the detail panel. Refetched after taps and changes.
const histories = ref<Record<number, HabitHistory>>({})
const histFailed = ref(false)
let histRun = 0
async function loadHistories() {
  const list = habits.value
  if (!list.length) return
  const run = ++histRun
  const query = { from: dates.value.from, to: dates.value.to }
  try {
    const got = await Promise.all(list.map(h => $fetch<HabitHistory>(`/api/habits/${h.id}/history`, { query })))
    if (run !== histRun) return
    histories.value = Object.fromEntries(got.map(x => [x.habit.id, x]))
    histFailed.value = false
  } catch {
    if (run === histRun) histFailed.value = true
  }
}
watch([rangeK, changes, () => habits.value.map(h => h.id).join(',')], (next, prev) => {
  if (prev && next[0] !== prev[0]) histories.value = {}
  void loadHistories()
}, { immediate: true })

// The open habit lives in the address (?habit=3), so the Today card can link to it and Back closes it.
const openId = computed(() => (typeof route.query.habit === 'string' ? Number(route.query.habit) : null))
const openHabit = computed(() => habits.value.find(h => h.id === openId.value) ?? null)
const open = (id: number) => router.push({ query: { ...route.query, habit: String(id) } })
function close() {
  const { habit: _, ...rest } = route.query
  void router.push({ query: rest })
}
const newOpen = ref(false)

const { data: healthRaw, error: healthError } = useAsyncData(() => `health-${rangeK.value}`, () => $fetch<HealthSummary>('/api/health/summary', { query: { from: dates.value.from, to: dates.value.to } }).then(v => ({ v, k: rangeK.value })), { server: false, lazy: true })
const health = computed(() => (healthRaw.value?.k === rangeK.value ? healthRaw.value.v : null))
// Today's steps (the tile and the by-hour card) come from their own small fetch, refreshed each minute with the habits.
const { data: todayHealth, error: todayHealthError, refresh: refreshTodayHealth } = useAsyncData(() => `health-today-${date.value}`, () => $fetch<HealthSummary>('/api/health/summary', { query: { from: date.value, to: date.value } }), { server: false, lazy: true })
useMinuteRefresh(() => Promise.all([refresh(), refreshTodayHealth()]), () => true)
// "Goal met X of Y days" is the dashboard's own count, from the steps habit's history (each day on its own goal).
const stepsMet = computed(() => {
  const id = habits.value.find(h => h.kind === 'steps')?.id
  const hist = id === undefined ? undefined : histories.value[id]
  return hist ? metOfDue(hist.days) : null
})
const stepsGoal = computed(() => habits.value.find(h => h.kind === 'steps')?.goal.target ?? null)
const tiles = computed(() => {
  const s = health.value
  if (!s) return []
  const t = todayHealth.value
  const todayRow = t?.days.at(-1)
  const todaySteps = t ? t.todayByHour.reduce((a, b) => a + b, 0) : null
  const split = t && todayRow?.steps ? t.devices.filter(d => todayRow.stepsByDevice[d.id]).map(d => `${d.name} ${Math.round((todayRow.stepsByDevice[d.id]! / todayRow.steps!) * 100)}%`).join(' · ') : ''
  const avgSteps = averageOf(s.days.map(d => d.steps))
  const rhr = newestOf(s.days.map(d => ({ date: d.date, v: d.restingHr })))
  const hrv = newestOf(s.days.map(d => ({ date: d.date, v: d.hrvMs })))
  const when = (d: string) => (d === date.value ? 'today' : fmtShortDate(d))
  const kcal = averageOf(s.days.map(d => d.activeKcal))
  const km = averageOf(s.days.map(d => d.distanceKm))
  return [
    { label: 'Steps today', value: todaySteps === null ? '–' : todaySteps.toLocaleString('en'), note: split, color: 'var(--c-steps)' },
    { label: 'Steps a day', value: avgSteps === null ? '–' : Math.round(avgSteps).toLocaleString('en'), note: `average, ${phrase.value}`, color: 'var(--c-steps)' },
    { label: 'Resting heart rate', value: rhr ? `${rhr.v} bpm` : '–', note: rhr ? when(rhr.date) : 'no readings yet' },
    { label: 'HRV', value: hrv ? `${hrv.v} ms` : '–', note: hrv ? when(hrv.date) : 'no readings yet' },
    { label: 'Active energy', value: kcal === null ? '–' : `${Math.round(kcal).toLocaleString('en')} kcal`, note: 'a day on average' },
    { label: 'Distance', value: km === null ? '–' : `${km.toFixed(1)} km`, note: 'a day on average' },
  ]
})
</script>

<template>
  <div class="wrap">
    <div class="head">
      <div>
        <h1><i class="dot" style="background: var(--c-water)" aria-hidden="true" />Habits and health</h1>
        <p>Kept by the dashboard, the same in Hearth on the phones and the Mac</p>
      </div>
      <div class="head-acts">
        <UiButton variant="outline" size="sm" @click="newOpen = true"><Plus aria-hidden="true" />New habit</UiButton>
        <RangePicker :model-value="range" :presets="presets" @update:model-value="setRange" />
      </div>
    </div>

    <div class="sect"><h2>Today</h2><span>{{ fmtLongDate(date) }}</span></div>
    <p v-if="failed && !today" class="m-0 text-[13px] text-destructive" role="alert">Couldn't load your habits. Try refreshing the page.</p>
    <div v-else-if="!today" class="habit-grid" role="status" aria-label="Loading habits">
      <UiSkeleton v-for="i in 6" :key="i" class="h-[150px] rounded-[10px] bg-muted-foreground/10" />
    </div>
    <div v-else class="habit-grid">
      <HabitsHabitCard
        v-for="h in habits" :key="h.id" :card="h" :plants="plants" :busy="busy.has(h.id)"
        @open="open(h.id)" @tap="k => tap(h, k)" @undo="undo(h)"
      />
      <button type="button" class="new-habit" @click="newOpen = true"><Plus :size="18" aria-hidden="true" />New habit</button>
    </div>
    <p v-if="today && !habits.some(h => h.kind === 'workouts')" class="hint">Workouts appears here by itself once openGym has a plan.</p>

    <div class="grid">
      <HabitsHabitOverview class="s7" :habits="habits" :histories="histories" :failed="histFailed" :from="dates.from" :to="dates.to" :phrase="phrase" @open="open" />
      <HabitsPlantsCard class="s5" :plants="plants" :habit="plantsHabit" :date="date" />
    </div>

    <div class="sect"><h2>Health</h2><span>From Health Connect and Apple Health · {{ phrase }}</span></div>
    <p v-if="healthError && !health" class="m-0 text-[13px] text-destructive" role="alert">Couldn't load health for this range. Try refreshing the page.</p>
    <section v-else class="tiles" aria-label="Health summary">
      <template v-if="health"><StatTile v-for="t in tiles" :key="t.label" :label="t.label" :value="t.value" :note="t.note" :color="t.color" /></template>
      <template v-else><UiSkeleton v-for="i in 6" :key="i" class="h-[104px] rounded-[10px] bg-muted-foreground/10" /></template>
    </section>
    <div class="grid">
      <HealthStepsCard class="s8" :summary="health" :failed="!!healthError" :goal="stepsGoal" :met="stepsMet" :phrase="phrase" />
      <HealthTodayHoursCard class="s4" :summary="todayHealth ?? null" :failed="!!todayHealthError" />
      <HealthHeartCard class="s4" :summary="health" :failed="!!healthError" />
      <HealthEnergyCard class="s4" :summary="health" :failed="!!healthError" />
      <HealthWeightCard class="s4" :summary="health" :failed="!!healthError" />
    </div>

    <HabitsHabitDetail
      :habit="openHabit" :history="openHabit ? histories[openHabit.id] ?? null : null" :failed="histFailed" :plants="plants"
      :glass-ml="today?.glassMl ?? 250" :date="date" :from="dates.from" :to="dates.to" :phrase="phrase" @close="close"
    />
    <HabitsHabitForm v-model:open="newOpen" :habit="null" />
  </div>
</template>

<style scoped>
h1 { display: flex; align-items: center; gap: 10px; }
.dot { width: 10px; height: 10px; border-radius: 3px; flex: none; }
.head-acts { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.sect { display: flex; align-items: baseline; gap: 10px; margin: 8px 0 -6px; flex-wrap: wrap; }
.sect h2 { margin: 0; font-size: 17px; font-weight: 600; }
.sect span { color: var(--text-muted); font-size: 13px; }
.habit-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--gap); }
.new-habit { border: 1px dashed var(--line2); border-radius: 10px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; color: var(--text-muted); font: inherit; font-weight: 500; min-height: 150px; background: none; cursor: pointer; }
.new-habit:hover { color: var(--text); border-color: var(--text-muted); }
.hint { margin: -8px 0 0; color: var(--text-muted); font-size: 12.5px; }
@media (max-width: 1100px) { .habit-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 859.98px) {
  .habit-grid { grid-template-columns: 1fr; gap: 8px; }
  .new-habit { min-height: 52px; flex-direction: row; }
}
</style>
