<script setup lang="ts">
import type { EChartsOption } from 'echarts'
import type { CodingInsightsDay } from '~~/shared/types/coding'

// A calendar heatmap of one daily figure in one sequential hue. Days before the dashboard started saving
// are drawn blank and say "Never saved" on hover; a saved day with nothing is the palest tint.
const props = defineProps<{
  days: CodingInsightsDay[]
  value: (d: CodingInsightsDay) => number | null
  format: (v: number) => string
  hue: string // a CSS token, e.g. '--c-coding'
}>()
const { css } = useChartTheme()
const NEVER = -1
const data = computed(() => props.days.map(d => [d.date, d.saved ? (props.value(d) ?? 0) : NEVER] as [string, number]))
const max = computed(() => Math.max(1e-9, ...data.value.map(d => d[1])))
const option = computed<EChartsOption>(() => {
  const days = props.days
  const hue = css(props.hue)
  return {
    tooltip: {
      formatter: (p: unknown) => {
        const [date, v] = (p as { value: [string, number] }).value
        return `<b>${fmtShortDate(date)}</b><br>${v === NEVER ? 'Never saved' : props.format(v)}`
      },
    },
    visualMap: {
      show: false, min: 0, max: max.value, dimension: 1,
      inRange: { color: [hue, hue], opacity: [0.14, 1] },
      outOfRange: { color: css('--panel2'), opacity: 1 },
    },
    calendar: {
      range: days.length ? [days[0]!.date, days[days.length - 1]!.date] : undefined,
      top: 22, left: 30, right: 6, bottom: 4, cellSize: ['auto', 13],
      splitLine: { show: false },
      itemStyle: { color: css('--panel2'), borderColor: css('--panel'), borderWidth: 2 },
      yearLabel: { show: false },
      dayLabel: { color: css('--muted'), firstDay: 1, nameMap: ['S', 'M', 'T', 'W', 'T', 'F', 'S'], fontSize: 10 },
      monthLabel: { color: css('--muted'), fontSize: 10 },
    },
    series: [{ type: 'heatmap', coordinateSystem: 'calendar', data: data.value, emphasis: { itemStyle: { borderColor: css('--text'), borderWidth: 1 } } }],
  }
})
</script>

<template>
  <Echart :option="option" :height="140" />
</template>
