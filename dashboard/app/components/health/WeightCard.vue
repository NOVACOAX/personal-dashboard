<script setup lang="ts">
import type { EChartsOption } from 'echarts'
import type { HealthSummary } from '~~/shared/types/health'

// Weight a day: openGym's weigh-ins first, a phone's weight on days without one (spec §7.6). More on Workouts.
const props = defineProps<{ summary: HealthSummary | null; failed: boolean }>()
const { axis, css } = useChartTheme()
const any = computed(() => !!props.summary?.days.some(d => d.weightKg !== null))
const option = computed<EChartsOption>(() => {
  const s = props.summary
  if (!s) return {}
  const w = weightDaySeries(s)
  const c = css('--c-workout')
  return {
    grid: { left: 40, right: 12, top: 16, bottom: 24 },
    tooltip: { trigger: 'item', formatter: (p: unknown) => {
      const x = p as { dataIndex: number; seriesName: string; value: number }
      return `<b>${fmtShortDate(s.days[x.dataIndex]!.date)}</b><br>${x.value} kg · ${x.seriesName === 'openGym' ? 'openGym' : 'from a phone'}`
    } },
    xAxis: { type: 'category', data: w.dates, ...axis(), axisLabel: { ...axis().axisLabel, formatter: (v: string) => dayLabel(v) } },
    yAxis: { type: 'value', scale: true, ...axis(), axisLabel: { ...axis().axisLabel, formatter: (v: number) => `${v} kg` } },
    series: [
      { name: 'openGym', type: 'line', data: w.series[0]!.data, connectNulls: true, symbolSize: 7, lineStyle: { opacity: 0 }, itemStyle: { color: c } },
      { name: 'Phone', type: 'line', data: w.series[1]!.data, connectNulls: true, symbolSize: 7, symbol: 'circle', lineStyle: { opacity: 0 }, itemStyle: { color: css('--panel'), borderColor: c, borderWidth: 1.6 } },
    ],
  }
})
</script>

<template>
  <Card title="Weight" color="var(--c-workout)" more="More on Workouts →" to="/workouts">
    <LoadState :ready="!!summary" :failed="failed && !summary" what="weight">
      <EmptyState v-if="!any" title="No weigh-ins in this range" text="Weigh-ins logged in openGym appear here; a phone's weight fills days without one." />
      <template v-else>
        <Echart :option="option" :height="200" />
        <div class="legend"><span><i style="background: var(--c-workout)" />openGym weigh-in</span><span><i style="border: 1.5px solid var(--c-workout); background: transparent" />from a phone (days without one)</span></div>
      </template>
    </LoadState>
  </Card>
</template>
