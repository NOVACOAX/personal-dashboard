<script setup lang="ts">
import type { EChartsOption } from 'echarts'
import type { HealthSummary } from '~~/shared/types/health'

// Resting heart rate and HRV a day; days with no reading are gaps, never zeros. The tooltip adds the day's range.
const props = defineProps<{ summary: HealthSummary | null; failed: boolean; phrase?: string; compact?: boolean }>()
const { axis, css } = useChartTheme()
const any = computed(() => !!props.summary?.days.some(d => d.restingHr !== null || d.hrvMs !== null || d.hrAvg !== null))
const option = computed<EChartsOption>(() => {
  const s = props.summary
  if (!s) return {}
  const h = heartSeries(s)
  const colors = [css('--cat-8'), css('--cat-7')]
  return {
    grid: { left: 36, right: 36, top: 16, bottom: 24 },
    tooltip: { trigger: 'axis', formatter: (ps: unknown) => {
      const i = (ps as { dataIndex: number }[])[0]!.dataIndex
      const d = s.days[i]!
      return [`<b>${fmtShortDate(d.date)}</b>`,
        `Resting ${d.restingHr ?? '–'} bpm · HRV ${d.hrvMs ?? '–'} ms`,
        d.hrAvg !== null ? `Heart rate ${d.hrMin}–${d.hrMax}, average ${d.hrAvg}` : 'No heart rate this day'].join('<br>')
    } },
    xAxis: { type: 'category', data: h.dates, boundaryGap: false, ...axis(), axisLabel: { ...axis().axisLabel, formatter: (v: string) => dayLabel(v) } },
    yAxis: [
      { type: 'value', scale: true, name: 'bpm', nameTextStyle: { color: css('--text-muted') }, ...axis() },
      { type: 'value', scale: true, name: 'ms', nameTextStyle: { color: css('--text-muted') }, ...axis(), splitLine: { show: false } },
    ],
    series: h.series.map((x, i) => ({ name: x.name, type: 'line', yAxisIndex: i, data: x.data, connectNulls: false, showSymbol: h.dates.length <= 31, symbolSize: 5, lineStyle: { width: 2, color: colors[i] }, itemStyle: { color: colors[i] } })),
  }
})
</script>

<template>
  <Card title="Heart" :more="compact ? phrase : undefined">
    <LoadState :ready="!!summary" :failed="failed && !summary" what="heart data">
      <EmptyState v-if="!any" title="No heart data in this range" text="Resting heart rate and HRV come from Health Connect and Apple Health, when a watch or ring records them." />
      <template v-else>
        <Echart :option="option" :height="compact ? 190 : 200" />
        <div class="legend"><span><i style="background: var(--cat-8)" />Resting heart rate, bpm</span><span><i style="background: var(--cat-7)" />HRV, ms</span></div>
        <small v-if="!compact" class="text-[12px] text-muted-foreground">Gaps are days with no reading. Hover a day for its heart rate range.</small>
      </template>
    </LoadState>
  </Card>
</template>
