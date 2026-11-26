<script setup lang="ts">
import type { EChartsOption } from 'echarts'
import type { HealthSummary } from '~~/shared/types/health'

// Steps a day over the range, split by the phone that counted each minute, with the goal line. `compact` is the
// smaller Workouts version.
const props = defineProps<{ summary: HealthSummary | null; failed: boolean; goal?: number | null; phrase: string; compact?: boolean }>()
const { axis, css } = useChartTheme()
const series = computed(() => (props.summary ? stepsSeries(props.summary) : null))
const shares = computed(() => (props.summary ? deviceShares(props.summary) : []))
const any = computed(() => !!props.summary?.days.some(d => d.steps))
const avg = computed(() => averageOf(props.summary?.days.map(d => d.steps) ?? []))
const km = computed(() => (props.summary?.days ?? []).reduce((a, d) => a + (d.distanceKm ?? 0), 0))
const metDays = computed(() => (props.goal ? (props.summary?.days ?? []).filter(d => (d.steps ?? 0) >= props.goal!).length : 0))
const counted = computed(() => (props.summary?.days ?? []).filter(d => d.steps !== null).length)
const OPACITY = [1, 0.45, 0.7, 0.3]
const option = computed<EChartsOption>(() => {
  const s = series.value
  if (!s) return {}
  return {
    grid: { left: 40, right: 12, top: 16, bottom: 24 },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: (ps: unknown) => {
      const list = ps as { axisValue: string; seriesName: string; value: number | null }[]
      const date = s.dates[s.dates.indexOf(list[0]!.axisValue)] ?? list[0]!.axisValue
      const total = list.reduce((a, p) => a + (p.value ?? 0), 0)
      return [`<b>${fmtShortDate(date)}</b> · ${total.toLocaleString('en')} steps`, ...list.filter(p => p.value).map(p => `${p.seriesName} ${p.value!.toLocaleString('en')}`)].join('<br>')
    } },
    xAxis: { type: 'category', data: s.dates, ...axis(), axisLabel: { ...axis().axisLabel, formatter: (v: string) => dayLabel(v) } },
    yAxis: { type: 'value', ...axis(), axisLabel: { ...axis().axisLabel, formatter: (v: number) => (v >= 1000 ? `${v / 1000}k` : String(v)) } },
    series: s.series.map((x, i) => ({
      name: x.name, type: 'bar', stack: 'steps', data: x.data, barMaxWidth: 18,
      itemStyle: { color: css('--c-steps'), opacity: OPACITY[i % OPACITY.length], borderRadius: i === s.series.length - 1 ? [2, 2, 0, 0] : 0 },
      ...(i === 0 && props.goal ? { markLine: { symbol: 'none', silent: true, lineStyle: { color: css('--text'), opacity: 0.5, type: 'dashed' }, label: { formatter: `goal ${props.goal.toLocaleString('en')}`, color: css('--text-muted'), position: 'insideEndTop' }, data: [{ yAxis: props.goal }] } } : {}),
    })),
  }
})
</script>

<template>
  <Card title="Steps" color="var(--c-steps)" :more="compact ? phrase : undefined" :sub="compact ? 'Steps a day · each minute counted once across both phones' : 'Each minute counted once, even with both phones in your pocket'">
    <LoadState :ready="!!summary" :failed="failed && !summary" what="steps">
      <EmptyState v-if="!any" title="No steps in this range" text="Steps come from Hearth on the phones, from Health Connect and Apple Health." />
      <template v-else>
        <Echart :option="option" :height="compact ? 190 : 230" />
        <div class="legend">
          <span v-for="(d, i) in shares" :key="d.id"><i :style="{ background: 'var(--c-steps)', opacity: OPACITY[i % OPACITY.length] }" />{{ d.name }} {{ d.pct }}%</span>
          <span v-if="compact">{{ km.toLocaleString('en', { maximumFractionDigits: 1 }) }} km walked in the range</span>
          <span v-else-if="avg !== null">Average {{ Math.round(avg).toLocaleString('en') }} a day<template v-if="goal"> · goal met {{ metDays }} of {{ counted }} days</template></span>
        </div>
      </template>
    </LoadState>
  </Card>
</template>
