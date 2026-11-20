<script setup lang="ts">
import type { EChartsOption } from 'echarts'

// Today against the 7-day daily average, as WakaTime shows it: a half gauge whose middle is "usual".
const props = defineProps<{ todaySec: number; avgSec: number; mostActive: { date: string; seconds: number } | null }>()
const { css } = useChartTheme()
const ratio = computed(() => (props.avgSec > 0 ? props.todaySec / props.avgSec : props.todaySec > 0 ? 2 : 0))
const pct = computed(() => Math.round((ratio.value - 1) * 100))
const line = computed(() => {
  if (props.avgSec <= 0) return props.todaySec > 0 ? 'No average yet to compare with' : 'Nothing yet today'
  if (pct.value === 0) return 'Same as usual'
  return `${pct.value > 0 ? '▲' : '▼'} ${Math.abs(pct.value)}% ${pct.value > 0 ? 'more' : 'less'} than usual`
})
const option = computed<EChartsOption>(() => ({
  tooltip: { show: false },
  series: [{
    type: 'gauge', startAngle: 180, endAngle: 0, min: 0, max: 2, radius: '100%', center: ['50%', '80%'],
    progress: { show: true, width: 16, itemStyle: { color: ratio.value >= 1 ? css('--good') : css('--c-coding') } },
    axisLine: { lineStyle: { width: 16, color: [[1, css('--panel2')]] } },
    axisTick: { show: false }, splitLine: { show: false }, axisLabel: { show: false }, pointer: { show: false },
    anchor: { show: false }, title: { show: false }, detail: { show: false },
    data: [{ value: Math.min(2, ratio.value) }],
  }],
}))
</script>

<template>
  <div class="gauge-wrap">
    <Echart :option="option" :height="150" />
    <p class="big" :class="{ up: pct > 0 && avgSec > 0 }">{{ line }}</p>
    <p class="m-0 text-[13px] text-muted-foreground">{{ fmtSec(todaySec) }} today · {{ fmtSec(avgSec) }} daily average<template v-if="mostActive"> · {{ fmtShortDate(mostActive.date) }} most active</template></p>
  </div>
</template>

<style scoped>
.gauge-wrap { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 4px; }
.big { margin: -24px 0 0; font-size: 16px; font-weight: 600; }
</style>
