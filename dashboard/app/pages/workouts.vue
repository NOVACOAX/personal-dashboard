<script setup lang="ts">
import type { EChartsOption } from 'echarts'
import { ExternalLink } from 'lucide-vue-next'
import type { HealthSummary } from '~~/shared/types/health'
import type { WeightSeries, WorkoutsSummary } from '~~/shared/types/workouts'

// Workouts and weight (spec §8.7): from openGym on the server.
useHead({ title: 'Workouts' })
const route = useRoute()
const router = useRouter()
const { axis, css } = useChartTheme()

const { range, dates, phrase, key: rangeK, presets, set: setRange } = usePageRange('workouts')
const { data: links } = useFetch<{ opengym: string | null }>('/api/sources/links', { server: false, lazy: true })
// Training days cover the range, but never less than 13 weeks.
const heatPhrase = computed(() => (dates.value.days > 91 ? phrase.value : 'last 13 weeks'))

const opts = { server: false, lazy: true } as const
const q = computed(() => ({ from: dates.value.from, to: dates.value.to }))
const { data: raw, error } = useAsyncData(() => `workouts-${rangeK.value}`, () => $fetch<WorkoutsSummary>('/api/workouts/summary', { query: q.value }).then(v => ({ v, r: rangeK.value })), opts)
const s = computed(() => (raw.value?.r === rangeK.value ? raw.value.v : null))
// The weight chart always shows at least 90 days, so a few weigh-ins still make a line.
const weightFrom = computed(() => (dates.value.days < 90 ? shiftDate(dates.value.to, -89) : dates.value.from))
const { data: weight, error: weightError } = useAsyncData(() => `weight-${weightFrom.value}-${dates.value.to}`, () => $fetch<WeightSeries>('/api/weight', { query: { from: weightFrom.value, to: dates.value.to } }), opts)

// Steps and heart from the phones (Health Connect / Apple Health), over the same range.
const { data: healthRaw, error: healthError } = useAsyncData(() => `workouts-health-${rangeK.value}`, () => $fetch<HealthSummary>('/api/health/summary', { query: q.value }).then(v => ({ v, r: rangeK.value })), opts)
const health = computed(() => (healthRaw.value?.r === rangeK.value ? healthRaw.value.v : null))
const avgSteps = computed(() => (health.value ? averageOf(health.value.days.map(d => d.steps)) : null))

const tonnes = (kg: number) => (kg >= 10_000 ? `${Math.round(kg / 100) / 10} t` : `${kg.toLocaleString('en')} kg`)
const tiles = computed(() => {
  const x = s.value
  if (!x) return []
  const t = x.tiles
  const perWeek = t.workouts.value / Math.max(1, dates.value.days / 7)
  const w = t.weight.value
  return [
    { label: 'Workouts', value: String(t.workouts.value), delta: countDelta(t.workouts.value, t.workouts.previous, 'more'), note: dates.value.days >= 7 ? `${Math.round(perWeek * 10) / 10} a week` : '' },
    { label: 'Time training', value: fmtMinutes(t.minutes.value), delta: delta(t.minutes.value, t.minutes.previous, 'more'), note: t.workouts.value ? `${fmtMinutes(t.minutes.value / t.workouts.value)} a session` : '' },
    { label: 'Volume', value: tonnes(t.volumeKg.value), delta: delta(t.volumeKg.value, t.volumeKg.previous, 'more'), note: 'weight × reps, done sets' },
    { label: 'Personal records', value: String(t.prs.value), delta: countDelta(t.prs.value, t.prs.previous, 'more'), note: phrase.value },
    { label: 'Weight', value: w ? `${w.latest} kg` : '–', note: w?.change !== null && w?.change !== undefined ? `${w.change > 0 ? '+' : w.change < 0 ? '−' : '±'}${Math.abs(w.change)} kg since the last weigh-in before` : w ? 'latest weigh-in' : 'no weigh-ins yet' },
    { label: 'Steps', value: avgSteps.value === null ? '–' : Math.round(avgSteps.value).toLocaleString('en'), note: avgSteps.value === null ? 'none from the phones yet' : `a day, ${phrase.value}`, color: 'var(--c-steps)' },
  ]
})

const weightOption = computed<EChartsOption>(() => {
  const w = weight.value
  const pts = (w?.points ?? []).map(p => [p.at, p.weight])
  const avg = (w?.avg7 ?? []).map(a => [`${a.date}T12:00:00+03:00`, a.weight])
  return {
    grid: { left: 44, right: 12, top: 14, bottom: 26 },
    tooltip: { trigger: 'axis', formatter: (ps: unknown) => {
      const list = ps as { seriesName: string; value: [string, number] }[]
      const at = list[0]!.value[0]
      return [`<b>${fmtShortDate(localDateOf(at))}</b>`, ...list.map(p => `${p.seriesName} ${p.value[1]} kg`)].join('<br>')
    } },
    // The whole window, even with a single weigh-in, so the axis reads in days rather than hours.
    xAxis: { type: 'time', min: `${weightFrom.value}T00:00:00+03:00`, max: `${shiftDate(dates.value.to, 1)}T00:00:00+03:00`, ...axis(), splitLine: { show: false } },
    yAxis: { type: 'value', scale: true, ...axis(), axisLabel: { ...axis().axisLabel, formatter: (v: number) => `${v} kg` } },
    series: [
      { name: 'Weigh-in', type: 'line', showSymbol: true, symbolSize: 7, lineStyle: { opacity: 0 }, itemStyle: { color: css('--c-workout') }, data: pts },
      { name: '7-day average', type: 'line', showSymbol: false, smooth: false, lineStyle: { width: 2, color: css('--text') }, itemStyle: { color: css('--text') }, data: avg },
    ],
  }
})

// At least thirteen weeks, Monday at the top, one column per week.
const heatCols = computed(() => {
  const days = s.value?.trainingDays ?? []
  if (!days.length) return []
  const firstWeekday = (new Date(`${days[0]!.date}T00:00:00Z`).getUTCDay() + 6) % 7
  const cells: ({ date: string; volume: number } | null)[] = [...Array(firstWeekday).fill(null), ...days]
  const cols: (typeof cells)[] = []
  for (let i = 0; i < cells.length; i += 7) cols.push(cells.slice(i, i + 7))
  return cols
})
// A long range has more weeks than the card shows: open on the latest ones (the oldest are a scroll away).
const heatEl = ref<HTMLElement | null>(null)
watch(heatCols, async () => {
  await nextTick()
  if (heatEl.value) heatEl.value.scrollLeft = heatEl.value.scrollWidth
}, { flush: 'post' })
const heatMax = computed(() => Math.max(1, ...(s.value?.trainingDays ?? []).map(d => d.volume)))
const heatBg = (v: number) => (v ? `color-mix(in srgb, var(--c-workout) ${Math.round(35 + (v / heatMax.value) * 65)}%, var(--panel2))` : 'var(--panel2)')
const muscleMax = computed(() => Math.max(1, ...(s.value?.muscles ?? []).map(m => m.sets)))
const today = todayLocal()
const when = (iso: string) => (localDateOf(iso) === today ? `Today ${fmtClock(iso)}` : fmtShortDate(localDateOf(iso)))
</script>

<template>
  <div class="wrap">
    <div class="head">
      <div>
        <h1><i class="dot" style="background: var(--c-workout)" aria-hidden="true" />Workouts and weight</h1>
        <p>From openGym on your server · {{ comparedPhrase(dates.days) }}</p>
      </div>
      <div class="head-acts">
        <UiButton v-if="links?.opengym" as="a" :href="links.opengym" target="_blank" rel="noopener noreferrer" variant="outline" size="sm">
          Open openGym <ExternalLink aria-hidden="true" />
        </UiButton>
        <RangePicker :model-value="range" :presets="presets" @update:model-value="setRange" />
      </div>
    </div>
    <SourceWarning :sources="['opengym']" />

    <p v-if="error && !s" class="m-0 text-[13px] text-destructive" role="alert">Couldn't load workouts for this range. Try refreshing the page.</p>
    <section v-else class="tiles" aria-label="Summary">
      <template v-if="s">
        <StatTile v-for="t in tiles" :key="t.label" :label="t.label" :value="t.value" :delta="t.delta" :note="t.note" :color="t.color" />
      </template>
      <template v-else>
        <UiSkeleton v-for="i in 6" :key="i" class="h-[104px] rounded-[10px] bg-muted-foreground/10" />
      </template>
    </section>

    <div class="grid">
      <Card class="s8" title="Weight" color="var(--c-workout)" :sub="`Each dot is a weigh-in · line is the 7-day average${dates.days < 90 ? ' · always at least the last 90 days' : ''}`">
        <LoadState :ready="!!weight" :failed="!!weightError && !weight" what="weight">
          <EmptyState v-if="weight && !weight.points.length" title="No weigh-ins in this range" text="Weigh-ins logged in openGym appear here." />
          <Echart v-else :option="weightOption" :height="230" />
        </LoadState>
      </Card>
      <Card class="s4" title="Training days" :more="heatPhrase">
        <LoadState :ready="!!s" :failed="false" what="training days">
          <div ref="heatEl" class="heat" role="img" :aria-label="`${(s?.trainingDays ?? []).filter(d => d.volume).length} training days ${heatPhrase === 'last 13 weeks' ? 'in the last 13 weeks' : heatPhrase}`">
            <div v-for="(col, i) in heatCols" :key="i" class="col">
              <span v-for="(c, j) in col" :key="j" class="cell" :style="{ background: c ? heatBg(c.volume) : 'transparent' }" :title="c ? `${fmtShortDate(c.date)}${c.volume ? ` · ${c.volume.toLocaleString('en')} kg` : ''}` : ''" />
            </div>
          </div>
          <p class="note">Mon at the top · darker = more volume</p>
        </LoadState>
      </Card>

      <template v-if="s && !s.anyWorkouts">
        <Card class="s12" title="Workouts">
          <EmptyState title="No workouts in openGym yet" text="No workouts in openGym yet; they appear after your next session." />
        </Card>
      </template>
      <template v-else>
        <Card class="s7" title="Recent workouts" :more="phrase">
          <LoadState :ready="!!s" :failed="false" what="workouts">
            <p v-if="s && !s.recent.length" class="m-0 text-[13px] text-muted-foreground">No workouts in this range.</p>
            <ul v-else class="recent">
              <li v-for="w in s?.recent ?? []" :key="w.at">
                <span class="d">{{ when(w.at) }}</span>
                <span class="nm"><b>{{ w.name ?? 'Workout' }}</b><small>{{ w.exercises.join(', ') }}{{ w.setsPlanned ? ` · ${w.setsDone} of ${w.setsPlanned} sets` : '' }}</small></span>
                <span class="nums">
                  <span v-if="w.minutes !== null">{{ fmtMinutes(w.minutes) }}</span>
                  <span v-if="w.volume">{{ w.volume.toLocaleString('en') }} kg</span>
                  <span v-if="w.prs" class="pr">{{ w.prs }} {{ w.prs === 1 ? 'PR' : 'PRs' }}</span>
                </span>
              </li>
            </ul>
          </LoadState>
        </Card>
        <Card class="s5" title="Sets per muscle group" :more="phrase">
          <LoadState :ready="!!s" :failed="false" what="muscle groups">
            <p v-if="s && !s.muscles.length" class="m-0 text-[13px] text-muted-foreground">No sets in this range.</p>
            <div v-else class="rows">
              <BarRow v-for="m in s?.muscles ?? []" :key="m.category" :name="m.category" :value="`${m.sets} sets`" :pct="(m.sets / muscleMax) * 100" color="var(--c-workout)" />
            </div>
          </LoadState>
        </Card>
        <Card class="s12" title="Best sets" sub="Heaviest done set per exercise, against the period before">
          <LoadState :ready="!!s" :failed="false" what="best sets">
            <p v-if="s && !s.best.length" class="m-0 text-[13px] text-muted-foreground">No done sets in this range.</p>
            <div v-else class="scroll">
              <UiTable class="tbl">
                <UiTableHeader><UiTableRow><UiTableHead>Exercise</UiTableHead><UiTableHead>Best</UiTableHead><UiTableHead>Period before</UiTableHead></UiTableRow></UiTableHeader>
                <UiTableBody><UiTableRow v-for="b in s?.best ?? []" :key="b.exercise"><UiTableCell>{{ b.exercise }}</UiTableCell><UiTableCell>{{ b.best }}</UiTableCell><UiTableCell class="muted">{{ b.then ?? '–' }}</UiTableCell></UiTableRow></UiTableBody>
              </UiTable>
            </div>
          </LoadState>
        </Card>
      </template>

      <HealthStepsCard class="s6" :summary="health" :failed="!!healthError" :phrase="phrase" compact />
      <HealthHeartCard class="s6" :summary="health" :failed="!!healthError" :phrase="phrase" compact />
    </div>
  </div>
</template>

<style scoped>
h1 { display: flex; align-items: center; gap: 10px; }
.dot { width: 10px; height: 10px; border-radius: 3px; flex: none; }
.heat { display: flex; gap: 3px; overflow-x: auto; }
.col { display: flex; flex-direction: column; gap: 3px; }
.cell { width: 14px; height: 14px; border-radius: 3px; display: block; }
.note { margin: 0; color: var(--text-muted); font-size: 12px; }
.recent { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.recent li { display: grid; grid-template-columns: 90px minmax(0, 1fr) auto; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--line); align-items: center; }
.recent .d { color: var(--text-muted); font-size: 12px; }
.recent .nm { display: flex; flex-direction: column; min-width: 0; }
.recent .nm small { color: var(--text-muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nums { display: flex; flex-direction: column; align-items: flex-end; font-size: 12px; color: var(--soft); }
.pr { color: var(--c-workout); }
.rows { display: flex; flex-direction: column; gap: 10px; }
.muted { color: var(--text-muted); }
.head-acts { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
</style>
