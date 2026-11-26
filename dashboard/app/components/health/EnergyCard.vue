<script setup lang="ts">
import type { EChartsOption } from 'echarts'
import type { HealthSummary } from '~~/shared/types/health'

// Active energy (bars) and distance (line) a day, each hour counted from the phone that saw more.
const props = defineProps<{ summary: HealthSummary | null; failed: boolean }>()
const { axis, css } = useChartTheme()
const any = computed(() => !!props.summary?.days.some(d => d.activeKcal !== null || d.distanceKm !== null))
const avgKcal = computed(() => averageOf(props.summary?.days.map(d => d.activeKcal) ?? []))
const avgKm = computed(() => averageOf(props.summary?.days.map(d => d.distanceKm) ?? []))
const option = computed<EChartsOption>(() => {
  const s = props.summary
  if (!s) return {}
  const e = energySeries(s)
  return {
    grid: { left: 40, right: 36, top: 16, bottom: 24 },
    tooltip: { trigger: 'axis', formatter: (ps: unknown) => {
      const d = s.days[(ps as { dataIndex: number }[])[0]!.dataIndex]!
      return `<b>${fmtShortDate(d.date)}</b><br>${d.activeKcal ?? '–'} kcal · ${d.distanceKm ?? '–'} km`
    } },
    xAxis: { type: 'category', data: e.dates, ...axis(), axisLabel: { ...axis().axisLabel, formatter: (v: string) => dayLabel(v) } },
    yAxis: [
      { type: 'value', name: 'kcal', nameTextStyle: { color: css('--text-muted') }, ...axis() },
      { type: 'value', name: 'km', nameTextStyle: { color: css('--text-muted') }, ...axis(), splitLine: { show: false } },
    ],
    series: [
      { name: e.series[0]!.name, type: 'bar', data: e.series[0]!.data, barMaxWidth: 16, itemStyle: { color: css('--cat-2'), borderRadius: [2, 2, 0, 0] } },
      { name: e.series[1]!.name, type: 'line', yAxisIndex: 1, data: e.series[1]!.data, connectNulls: false, showSymbol: false, lineStyle: { width: 2, color: css('--cat-1') }, itemStyle: { color: css('--cat-1') } },
    ],
  }
})
</script>

<template>
  <Card title="Active energy and distance">
    <LoadState :ready="!!summary" :failed="failed && !summary" what="energy and distance">
      <EmptyState v-if="!any" title="No energy or distance in this range" text="They come from Health Connect and Apple Health with your steps." />
      <template v-else>
        <Echart :option="option" :height="200" />
        <div class="legend">
          <span><i style="background: var(--cat-2)" />Active energy, kcal</span><span><i style="background: var(--cat-1)" />Distance, km</span>
          <span v-if="avgKcal !== null">Average {{ Math.round(avgKcal).toLocaleString('en') }} kcal<template v-if="avgKm !== null"> and {{ avgKm.toFixed(1) }} km</template> a day</span>
        </div>
      </template>
    </LoadState>
  </Card>
</template>
