<script setup lang="ts">
import type { EChartsOption } from 'echarts'
import type { MusicSource, MusicSummary } from '~~/shared/types/music'

// Listening per day, stacked by source, with the same day of the period before as a dashed line.
const props = defineProps<{ days: MusicSummary['perDay']; sources: MusicSource[] }>()
const { axis, css } = useChartTheme()
const { slot } = useSlotColors()

const option = computed<EChartsOption>(() => {
  const labels = props.days.map(d => fmtShortDate(d.date))
  return {
    grid: { left: 44, right: 12, top: 16, bottom: 28 },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (ps: unknown) => {
        const list = ps as { dataIndex: number; seriesName: string; value: number; color: string }[]
        const d = props.days[list[0]!.dataIndex]!
        const total = props.sources.reduce((s, k) => s + d.bySource[k], 0)
        const rows = list.filter(p => p.seriesName !== 'previous')
          .map(p => `<span style="color:${p.color}">●</span> ${p.seriesName} ${fmtMinutes(p.value)}`)
        return [`${fmtShortDate(d.date)} · <b>${fmtMinutes(total)}</b>`, ...rows, `Same day, period before ${fmtMinutes(d.previous)}`].join('<br>')
      },
    },
    xAxis: { type: 'category', data: labels, ...axis(), splitLine: { show: false } },
    yAxis: { type: 'value', ...axis(), axisLabel: { ...axis().axisLabel, formatter: (v: number) => (v >= 60 ? `${Math.round(v / 6) / 10} h` : `${v} m`) } },
    series: [
      ...props.sources.map(s => ({
        name: MUSIC_LABELS[s], type: 'bar' as const, stack: 'listen', barMaxWidth: 22,
        itemStyle: { color: slot(MUSIC_SLOTS[s]) }, data: props.days.map(d => d.bySource[s]),
      })),
      { name: 'previous', type: 'line' as const, symbol: 'none', lineStyle: { type: 'dashed' as const, width: 1.5, color: css('--muted') }, data: props.days.map(d => d.previous) },
    ],
  }
})
</script>

<template>
  <div>
    <Echart :option="option" :height="240" />
    <div class="legend">
      <span v-for="s in sources" :key="s"><i :style="{ background: slot(MUSIC_SLOTS[s]) }" />{{ MUSIC_LABELS[s] }}</span>
      <span><i class="dash" />Same day, period before</span>
    </div>
  </div>
</template>

<style scoped>
.legend { margin-top: 6px; }
.dash { background: none !important; border-top: 2px dashed var(--muted); height: 0 !important; width: 14px !important; border-radius: 0 !important; }
</style>
