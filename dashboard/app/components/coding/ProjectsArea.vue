<script setup lang="ts">
import type { EChartsOption } from 'echarts'
import type { CodingOverview } from '~~/shared/types/coding'

// Hours per day, stacked by project. Projects with a colour slot get their own band; the rest are "Other".
// The crosshair tooltip lists each project's time that day.
const props = defineProps<{ days: CodingOverview['projectsByDay']; colors: Record<string, number | null>; height?: number }>()
const { slot, other } = useSlotColors()
const { axis } = useChartTheme()

const series = computed(() => {
  const totals = new Map<string, number>()
  for (const d of props.days) for (const [p, s] of Object.entries(d.seconds)) totals.set(p, (totals.get(p) ?? 0) + s)
  const named = [...totals.keys()].filter(p => props.colors[p] !== null && props.colors[p] !== undefined)
    .sort((a, b) => (totals.get(b) ?? 0) - (totals.get(a) ?? 0))
  const hasOther = [...totals.keys()].some(p => !named.includes(p))
  const rows = named.map(p => ({ name: p, color: slot(props.colors[p]), values: props.days.map(d => (d.seconds[p] ?? 0) / 3600) }))
  if (hasOther) {
    rows.push({ name: 'Other', color: other(), values: props.days.map(d => Object.entries(d.seconds).filter(([p]) => !named.includes(p)).reduce((n, [, s]) => n + s, 0) / 3600) })
  }
  return rows
})

const option = computed<EChartsOption>(() => ({
  grid: { left: 36, right: 12, top: 12, bottom: 28 },
  tooltip: {
    trigger: 'axis',
    axisPointer: { type: 'line' },
    formatter: (ps: unknown) => {
      const list = (ps as { seriesName: string; value: number; color: string; dataIndex: number }[]).filter(p => p.value > 0)
      const i = (ps as { dataIndex: number }[])[0]?.dataIndex ?? 0
      const date = props.days[i]?.date ?? ''
      const total = list.reduce((n, p) => n + p.value, 0)
      const rows = list.sort((a, b) => b.value - a.value)
        .map(p => `<span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${p.color};margin-right:6px"></span>${p.seriesName} <b style="float:right;margin-left:16px">${fmtMinutes(p.value * 60)}</b>`)
      return `<b>${fmtShortDate(date)} · ${fmtMinutes(total * 60)}</b><br>${rows.join('<br>')}`
    },
  },
  xAxis: { type: 'category', boundaryGap: false, data: props.days.map(d => fmtShortDate(d.date)), ...axis(), splitLine: { show: false } },
  yAxis: { type: 'value', ...axis(), axisLabel: { ...axis().axisLabel, formatter: (v: number) => `${v} h` } },
  series: series.value.map(s => ({
    name: s.name, type: 'line', stack: 'p', smooth: 0.3, smoothMonotone: 'x', symbol: 'none', data: s.values,
    lineStyle: { width: 1, color: s.color }, itemStyle: { color: s.color }, areaStyle: { color: s.color, opacity: 0.8 },
  })),
}))
</script>

<template>
  <div>
    <Echart :option="option" :height="height ?? 240" />
    <div class="legend" role="list" aria-label="Projects">
      <span v-for="s in series" :key="s.name" role="listitem"><i :style="{ background: s.color }" aria-hidden="true" />{{ s.name }}</span>
    </div>
  </div>
</template>
