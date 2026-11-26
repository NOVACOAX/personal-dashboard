<script setup lang="ts">
import type { EChartsOption } from 'echarts'
import type { HealthSummary } from '~~/shared/types/health'

// Today's steps by hour, counted as the day's steps are, so the hours add up to today's total.
const props = defineProps<{ summary: HealthSummary | null; failed: boolean }>()
const { axis, css } = useChartTheme()
const total = computed(() => (props.summary?.todayByHour ?? []).reduce((a, b) => a + b, 0))
const option = computed<EChartsOption>(() => ({
  grid: { left: 36, right: 8, top: 12, bottom: 24 },
  tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: (ps: unknown) => {
    const p = (ps as { dataIndex: number; value: number }[])[0]!
    return `<b>${String(p.dataIndex).padStart(2, '0')}:00–${String(p.dataIndex + 1).padStart(2, '0')}:00</b><br>${p.value.toLocaleString('en')} steps`
  } },
  xAxis: { type: 'category', data: Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0')), ...axis(), axisLabel: { ...axis().axisLabel, interval: 5 } },
  yAxis: { type: 'value', minInterval: 1, ...axis(), axisLabel: { ...axis().axisLabel, formatter: (v: number) => (v >= 1000 ? `${v / 1000}k` : String(v)) } },
  series: [{ type: 'bar', data: props.summary?.todayByHour ?? [], itemStyle: { color: css('--c-steps'), borderRadius: [2, 2, 0, 0] } }],
}))
</script>

<template>
  <Card title="Today by hour" color="var(--c-steps)" more="Today">
    <LoadState :ready="!!summary" :failed="failed && !summary" what="today's steps">
      <Echart :option="option" :height="230" />
      <small class="text-[12px] text-muted-foreground">{{ total.toLocaleString('en') }} steps so far</small>
    </LoadState>
  </Card>
</template>
