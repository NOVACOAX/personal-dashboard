<script setup lang="ts" generic="T extends { date: string; saved: boolean }">
import type { EChartsOption } from 'echarts'

// A calendar heatmap (week columns) of one daily figure in one sequential hue. Days before the dashboard started
// saving are drawn blank and say "Never saved" on hover; a saved day with nothing is the palest tint.
// `hueOf` may give a day another hue (Screen time: a mostly doom-scrolling day is red); `tip` adds to the tooltip.
const props = defineProps<{
  days: T[]
  value: (d: T) => number | null
  format: (v: number) => string
  hue: string // a CSS token, e.g. '--c-coding'
  hueOf?: (d: T) => string | null
  tip?: (d: T) => string
}>()
const { css } = useChartTheme()
const NEVER = -1
type Cell = [string, number, number]
// A third value marks a day the figure doesn't apply to (e.g. no lines changed, so no AI share).
const cellOf = (d: T): Cell => {
  const v = props.value(d)
  return [d.date, v ?? 0, v === null ? 1 : 0]
}
const saved = computed(() => props.days.filter(d => d.saved).map(cellOf))
// One series per hue, each with its own colour scale (same top), so a day can switch hue.
const byHue = computed(() => {
  const m = new Map<string, Cell[]>()
  for (const d of props.days.filter(x => x.saved)) {
    const h = props.hueOf?.(d) ?? props.hue
    m.set(h, [...(m.get(h) ?? []), cellOf(d)])
  }
  if (!m.size) m.set(props.hue, [])
  return [...m.entries()]
})
const byDate = computed(() => new Map(props.days.map(d => [d.date, d])))
const never = computed(() => props.days.filter(d => !d.saved).map(d => [d.date, NEVER] as [string, number]))
// The top of the scale is the 95th percentile, so a few very long days don't wash out the rest.
const max = computed(() => {
  const vals = saved.value.map(d => d[1]).filter(v => v > 0).sort((a, b) => a - b)
  return vals.length ? Math.max(1e-9, vals[Math.min(vals.length - 1, Math.floor(vals.length * 0.95))]!) : 1
})
const option = computed<EChartsOption>(() => {
  const days = props.days
  return {
    tooltip: {
      formatter: (p: unknown) => {
        const [date, v, none] = (p as { value: [string, number, number?] }).value
        const d = byDate.value.get(date)
        const extra = d && v !== NEVER && props.tip ? props.tip(d) : ''
        return `<b>${fmtShortDate(date)}</b><br>${v === NEVER ? 'Never saved' : none ? 'Nothing to measure' : props.format(v)}${extra ? `<br>${extra}` : ''}`
      },
    },
    visualMap: byHue.value.map(([h], i) => ({
      show: false, seriesIndex: i, min: 0, max: max.value, dimension: 1,
      inRange: { color: [css(h), css(h)], opacity: [0.18, 1] },
    })),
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
      ...byHue.value.map(([, data]) => ({ type: 'heatmap' as const, coordinateSystem: 'calendar' as const, data, emphasis: { itemStyle: { borderColor: css('--text'), borderWidth: 1 } } })),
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
