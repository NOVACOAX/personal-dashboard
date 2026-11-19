<script setup lang="ts">
import type { EChartsOption } from 'echarts'
import type { ReadingDay } from '~~/shared/types/reading'

// Reading by date (the user's request): Kavita and physical stacked per day, as minutes, pages or sessions.
// Hover lists the books; a click opens that day in the timeline.
const props = defineProps<{ days: ReadingDay[] }>()
type Metric = 'minutes' | 'pages' | 'sessions'
const metric = ref<Metric>('minutes')
const router = useRouter()
const { axis, css } = useChartTheme()
const { rank } = useSlotColors()

const parts = (d: ReadingDay): [number, number] => (metric.value === 'minutes'
  ? [d.kavitaMin, d.physicalMin]
  : metric.value === 'pages' ? [d.kavitaPages, d.physicalPages] : [d.kavitaSessions, d.physicalSessions])
const option = computed<EChartsOption>(() => ({
  grid: { left: 40, right: 10, top: 12, bottom: 26 },
  tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: (ps: unknown) => {
    const d = props.days[(ps as { dataIndex: number }[])[0]!.dataIndex]!
    const head = `<b>${fmtShortDate(d.date)}</b> · ${fmtMinutes(d.kavitaMin + d.physicalMin)} · ${d.pages} pages`
    const books = d.books.map(b => `${b.title} ${fmtMinutes(b.minutes)} · ${b.pages} pages`)
    return [head, ...books, `Sessions ${d.sessions}`].join('<br>')
  } },
  xAxis: { type: 'category', data: props.days.map(d => fmtShortDate(d.date).replace(/^\w+ /, '')), ...axis(), splitLine: { show: false } },
  yAxis: { type: 'value', minInterval: 1, ...axis(), axisLabel: { ...axis().axisLabel, formatter: (v: number) => (metric.value === 'minutes' ? `${v} m` : String(v)) } },
  series: [
    { name: 'Kavita, on screen', type: 'bar', stack: 'r', barMaxWidth: 20, itemStyle: { color: css('--c-read') }, data: props.days.map(d => parts(d)[0]), cursor: 'pointer' },
    { name: 'Physical', type: 'bar', stack: 'r', barMaxWidth: 20, itemStyle: { color: rank(0) }, data: props.days.map(d => parts(d)[1]), cursor: 'pointer' },
  ],
}))
function open(p: { dataIndex?: number }) {
  const d = props.days[p.dataIndex ?? -1]
  if (d) void router.push(`/timeline?date=${d.date}`)
}
</script>

<template>
  <div class="bd">
    <div class="seg small" role="group" aria-label="Measure">
      <button v-for="m in (['minutes', 'pages', 'sessions'] as Metric[])" :key="m" type="button" :class="{ on: metric === m }" :aria-pressed="metric === m" @click="metric = m">{{ m[0]!.toUpperCase() + m.slice(1) }}</button>
    </div>
    <Echart :option="option" :height="220" @click="open" />
    <div class="legend">
      <span><i :style="{ background: 'var(--c-read)' }" />Kavita, on screen</span>
      <span><i :style="{ background: rank(0) }" />Physical</span>
      <span>Hover a day for the books and pages · click it to open that day in the timeline</span>
    </div>
  </div>
</template>

<style scoped>
.bd { display: flex; flex-direction: column; gap: 8px; }
.small { align-self: flex-start; }
.small button { min-height: 30px; padding: 3px 10px; font-size: 12.5px; }
</style>
