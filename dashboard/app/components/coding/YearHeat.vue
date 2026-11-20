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
// A third value marks a day the figure doesn't apply to (e.g. no lines changed, so no AI share).
const saved = computed(() => props.days.filter(d => d.saved).map((d) => {
  const v = props.value(d)
  return [d.date, v ?? 0, v === null ? 1 : 0] as [string, number, number]
}))
const never = computed(() => props.days.filter(d => !d.saved).map(d => [d.date, NEVER] as [string, number]))
// The top of the scale is the 95th percentile, so a few very long days don't wash out the rest.
const max = computed(() => {
  const vals = saved.value.map(d => d[1]).filter(v => v > 0).sort((a, b) => a - b)
  return vals.length ? Math.max(1e-9, vals[Math.min(vals.length - 1, Math.floor(vals.length * 0.95))]!) : 1
})
const option = computed<EChartsOption>(() => {
  const days = props.days
  const hue = css(props.hue)
  return {
    tooltip: {
      formatter: (p: unknown) => {
        const [date, v, none] = (p as { value: [string, number, number?] }).value
        return `<b>${fmtShortDate(date)}</b><br>${v === NEVER ? 'Never saved' : none ? 'Nothing to measure' : props.format(v)}`
      },
    },
    visualMap: {
      show: false, seriesIndex: 0, min: 0, max: max.value, dimension: 1,
      inRange: { color: [hue, hue], opacity: [0.18, 1] },
    },
    calendar: {
      range: days.length ? [days[0]!.date, days[days.length - 1]!.date] : undefined,
      top: 22, left: 30, right: 6, bottom: 4, cellSize: ['auto', 13],
      splitLine: { show: false },
      itemStyle: { color: css('--panel2'), borderColor: css('--panel'), borderWidth: 2 },
      yearLabel: { show: false },
      dayLabel: { color: css('--text-muted'), firstDay: 1, nameMap: ['S', 'M', 'T', 'W', 'T', 'F', 'S'], fontSize: 10 },
      monthLabel: { color: css('--text-muted'), fontSize: 10 },
    },
    series: [
      { type: 'heatmap', coordinateSystem: 'calendar', data: saved.value, emphasis: { itemStyle: { borderColor: css('--text'), borderWidth: 1 } } },
      // Never saved: flat grey, outside the colour scale, still with a tooltip.
      { type: 'heatmap', coordinateSystem: 'calendar', data: never.value, itemStyle: { color: css('--line') }, emphasis: { itemStyle: { borderColor: css('--text'), borderWidth: 1 } } },
    ],
  }
})
</script>

<template>
  <!-- On a phone a long range scrolls sideways instead of shrinking the cells to dots. -->
  <div class="heat" :class="{ long: days.length > 120 }" tabindex="0" role="group" aria-label="Calendar heatmap, scrolls sideways on small screens">
    <div class="inner"><Echart :option="option" :height="140" /></div>
  </div>
</template>

<style scoped>
.heat { overflow-x: auto; }
@media (max-width: 859.98px) {
  .heat.long .inner { min-width: 680px; }
}
</style>
