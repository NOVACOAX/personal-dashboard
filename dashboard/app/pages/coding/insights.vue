<script setup lang="ts">
import type { EChartsOption } from 'echarts'
import type { CodingInsights, CodingInsightsDay } from '~~/shared/types/coding'

// Coding Insights (spec §8.3): weekday averages, seven year heatmaps, AI against you, models and a few
// facts. Range in the address: ?range=30d|180d|year|all (default year, the last 365 days).
useHead({ title: 'Coding insights' })
const route = useRoute()
const router = useRouter()
const { axis, css } = useChartTheme()

const RANGES = [
  { id: '30d', label: '30 days', phrase: 'the last 30 days' },
  { id: '180d', label: '6 months', phrase: 'the last 6 months' },
  { id: 'year', label: '12 months', phrase: 'the last 12 months' },
  { id: 'all', label: 'All', phrase: 'since 28 January 2026' },
] as const
type R = typeof RANGES[number]['id']
const range = computed<R>(() => (RANGES.some(r => r.id === route.query.range) ? route.query.range as R : 'year'))
const phrase = computed(() => RANGES.find(r => r.id === range.value)!.phrase)
function setRange(r: R) { void router.push({ path: '/coding/insights', query: r === 'year' ? {} : { range: r } }) }

const { data: raw, error } = useAsyncData(
  () => `coding-ins-${range.value}`,
  () => $fetch<CodingInsights>('/api/coding/insights', { query: { range: range.value } }).then(v => ({ ...v, range: range.value })),
  { server: false, lazy: true },
)
const v = computed(() => (raw.value?.range === range.value ? raw.value : null))

const hours = (s: number) => fmtSec(s)
const HEATS: { title: string; note: string; hue: string; value: (d: CodingInsightsDay) => number | null; format: (n: number) => string }[] = [
  { title: 'Activity', note: 'Coding time per day', hue: '--c-coding', value: d => d.seconds, format: n => `${hours(n)} coding` },
  { title: 'AI share', note: 'Share of changed lines written by AI', hue: '--c-coding', value: d => d.aiShare, format: n => `${Math.round(n)}% of lines by AI` },
  { title: 'Coding hours by hand', note: 'Coding, debugging, building and tests', hue: '--c-music', value: d => d.handSec, format: n => `${hours(n)} by hand` },
  { title: 'Lines by hand', note: 'Lines you added and removed', hue: '--c-music', value: d => d.handLines, format: n => `${compact(n)} lines by hand` },
  { title: 'AI coding hours', note: 'The "AI Coding" category', hue: '--c-coding', value: d => d.aiSec, format: n => `${hours(n)} AI coding` },
  { title: 'AI lines', note: 'Lines AI added and removed', hue: '--c-coding', value: d => d.aiLines, format: n => `${compact(n)} AI lines` },
  { title: 'AI spend', note: 'Model cost per day', hue: '--c-read', value: d => d.aiCost, format: n => `${usd(n)} on AI` },
]

const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const weekdayOption = computed<EChartsOption>(() => {
  const w = v.value?.weekdays ?? []
  const parts = [
    { name: 'AI coding', key: 'ai' as const, color: css('--c-coding') },
    { name: 'Other', key: 'other' as const, color: css('--c-screen') },
    { name: 'Coding by hand', key: 'hand' as const, color: css('--c-music') },
  ]
  return {
    grid: { left: 84, right: 16, top: 8, bottom: 24 },
    tooltip: {
      trigger: 'axis', axisPointer: { type: 'shadow' },
      formatter: (ps: unknown) => {
        const list = ps as { seriesName: string; value: number; color: string; name: string }[]
        return `<b>${list[0]?.name}</b><br>${list.map(p => `${p.seriesName} <b style="float:right;margin-left:16px">${fmtMinutes(p.value * 60)}</b>`).join('<br>')}`
      },
    },
    legend: { show: false },
    xAxis: { type: 'value', ...axis(), axisLabel: { ...axis().axisLabel, formatter: (n: number) => `${n} h` } },
    yAxis: { type: 'category', inverse: true, data: WEEK, ...axis(), splitLine: { show: false } },
    series: parts.map(p => ({ name: p.name, type: 'bar', stack: 'w', barMaxWidth: 18, itemStyle: { color: p.color }, data: w.map(x => x[p.key] / 3600) })),
  }
})
const weekLegend = computed(() => [['AI coding', '--c-coding'], ['Other', '--c-screen'], ['Coding by hand', '--c-music']])

const timeItems = computed(() => (v.value ? [{ name: 'AI', seconds: v.value.aiVsYou.time.ai }, { name: 'You', seconds: v.value.aiVsYou.time.hand }] : []))
const lineItems = computed(() => {
  const l = v.value?.aiVsYou.lines
  return l ? [{ name: 'AI added', seconds: l.aiAdd }, { name: 'AI removed', seconds: l.aiDel }, { name: 'You added', seconds: l.humanAdd }, { name: 'You removed', seconds: l.humanDel }] : []
})
const modelTotals = computed(() => {
  const m = v.value?.models ?? []
  return { lines: m.reduce((n, x) => n + x.lines, 0), cost: m.reduce((n, x) => n + x.cost, 0) }
})
const longDate = (d: string) => fmtLongDate(d)
const facts = computed(() => {
  const f = v.value?.facts
  if (!f) return []
  return [
    { k: 'Coded', v: `${fmtSec(f.totalSec)}`, n: `${fmtSec(f.dailyAvgSec)} a day on average` },
    { k: 'Most active day', v: f.mostActive ? longDate(f.mostActive.date) : '–', n: f.mostActive ? fmtSec(f.mostActive.seconds) : '' },
    { k: 'Top languages', v: f.topLanguages.join(', ') || '–', n: '' },
    { k: 'Top projects', v: f.topProjects.join(', ') || '–', n: '' },
    { k: 'Operating system', v: f.topOs ?? '–', n: '' },
    { k: 'Longest streak', v: f.longestStreak ? `${f.longestStreak.days} ${f.longestStreak.days === 1 ? 'day' : 'days'}` : '–', n: f.longestStreak ? `${fmtDayMonth(f.longestStreak.from)} – ${fmtDayMonth(f.longestStreak.to)}` : '' },
  ]
})
</script>

<template>
  <div class="wrap">
    <div class="head">
      <div>
        <h1><i class="dot" style="background: var(--c-coding)" aria-hidden="true" />Coding insights</h1>
        <p>Days before 28 January 2026 were never saved, so they stay blank.</p>
      </div>
      <div class="tools">
        <nav class="seg" aria-label="Coding pages">
          <NuxtLink to="/coding">Overview</NuxtLink>
          <NuxtLink to="/coding/insights" class="on" aria-current="page">Insights</NuxtLink>
        </nav>
        <div class="seg" role="group" aria-label="Range">
          <button v-for="r in RANGES" :key="r.id" type="button" :class="{ on: range === r.id }" :aria-pressed="range === r.id" @click="setRange(r.id)">{{ r.label }}</button>
        </div>
      </div>
    </div>

    <LoadState :ready="!!v" :failed="!!error && !v" what="coding insights">
      <div v-if="v" class="grid">
        <Card class="s12" title="Weekday average" sub="Hours per weekday">
          <Echart :option="weekdayOption" :height="230" />
          <div class="legend" role="list" aria-label="Series">
            <span v-for="[n, t] in weekLegend" :key="n" role="listitem"><i :style="{ background: `var(${t})` }" aria-hidden="true" />{{ n }}</span>
          </div>
        </Card>

        <Card v-for="h in HEATS" :key="h.title" class="s12" :title="h.title" :sub="h.note" :more="phrase">
          <CodingYearHeat :days="v.days" :value="h.value" :format="h.format" :hue="h.hue" />
        </Card>

        <Card class="s6" title="AI against you, time" :more="phrase">
          <CodingDonut :items="timeItems" />
        </Card>
        <Card class="s6" title="AI against you, lines" :more="phrase">
          <CodingDonut :items="lineItems" unit="lines" />
        </Card>

        <Card class="s12" title="AI models" :sub="`${compact(modelTotals.lines)} lines changed by AI · ${usd(modelTotals.cost)} estimated`">
          <p v-if="!v.models.length" class="m-0 text-[13px] text-muted-foreground">No AI model use in this range.</p>
          <div v-else class="table-wrap">
            <table class="models">
              <thead><tr><th>Model</th><th>Lines</th><th>Tokens in</th><th>Tokens out</th><th>Cost</th><th>Share of lines</th></tr></thead>
              <tbody>
                <tr v-for="m in v.models" :key="m.name">
                  <td>{{ m.name }}</td>
                  <td>{{ m.lines.toLocaleString('en') }}</td>
                  <td>{{ compact(m.inTokens) }}</td>
                  <td>{{ compact(m.outTokens) }}</td>
                  <td>{{ usd(m.cost) }}</td>
                  <td>{{ modelTotals.lines ? Math.round((m.lines / modelTotals.lines) * 100) : 0 }}%</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>

        <Card class="s12" title="The year in a few lines" :more="phrase">
          <dl class="facts">
            <div v-for="f in facts" :key="f.k"><dt>{{ f.k }}</dt><dd>{{ f.v }}<small v-if="f.n">{{ f.n }}</small></dd></div>
          </dl>
        </Card>
      </div>
    </LoadState>
  </div>
</template>

<style scoped>
h1 { display: flex; align-items: center; gap: 10px; }
.dot { width: 10px; height: 10px; border-radius: 3px; flex: none; }
.tools { display: flex; gap: 8px; flex-wrap: wrap; }
.table-wrap { overflow-x: auto; }
.models { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.models th { text-align: left; color: var(--text-muted); font-weight: 500; padding: 6px 8px; border-bottom: 1px solid var(--line); white-space: nowrap; }
.models td { padding: 7px 8px; border-bottom: 1px solid var(--line); white-space: nowrap; }
.models th:not(:first-child), .models td:not(:first-child) { text-align: right; }
.facts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px 20px; margin: 0; }
.facts dt { color: var(--text-muted); font-size: 12px; }
.facts dd { margin: 2px 0 0; font-weight: 600; display: flex; flex-direction: column; }
.facts small { color: var(--text-muted); font-weight: 400; font-size: 12px; }
@media (max-width: 859.98px) { .facts { grid-template-columns: 1fr 1fr; } }
</style>
