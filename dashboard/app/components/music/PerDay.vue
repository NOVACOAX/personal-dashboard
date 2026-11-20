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
        const list = ps as { dataIndex: number }[]
        const d = props.days[list[0]!.dataIndex]!
        const total = props.sources.reduce((s, k) => s + d.bySource[k], 0)
        const rows = props.sources.filter(k => d.bySource[k] > 0)
          .map(k => `<span style="color:${slot(MUSIC_SLOTS[k])}">●</span> ${MUSIC_LABELS[k]} ${fmtMinutes(d.bySource[k])}`)
        return [`${fmtShortDate(d.date)} · <b>${fmtMinutes(total)}</b>`, ...rows, `Same day, period before ${fmtMinutes(d.previous)}`].join('<br>')
      },
    },
    xAxis: { type: 'category', data: labels, ...axis(), splitLine: { show: false } },
    // Hours on the axis, so its ticks are round numbers.
    yAxis: { type: 'value', ...axis(), axisLabel: { ...axis().axisLabel, formatter: (v: number) => `${v} h` } },
    series: [
      ...props.sources.map(s => ({
        name: MUSIC_LABELS[s], type: 'bar' as const, stack: 'listen', barMaxWidth: 22,
        itemStyle: { color: slot(MUSIC_SLOTS[s]) }, data: props.days.map(d => d.bySource[s] / 60),
      })),
      { name: 'previous', type: 'line' as const, symbol: 'none', lineStyle: { type: 'dashed' as const, width: 1.5, color: css('--text-muted') }, data: props.days.map(d => d.previous / 60) },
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
.dash { background: none !important; border-top: 2px dashed var(--text-muted); height: 0 !important; width: 14px !important; border-radius: 0 !important; }
</style>
