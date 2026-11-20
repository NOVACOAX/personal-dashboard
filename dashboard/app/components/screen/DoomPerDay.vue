<script setup lang="ts">
import type { EChartsOption } from 'echarts'
import type { ScreenSummary } from '~~/shared/types/screentime'

// Doom-scrolling per day, phone app and Mac web stacked, against the daily limit set in Settings.
const props = defineProps<{ days: ScreenSummary['doomPerDay']; limitMin: number }>()
const { axis, css } = useChartTheme()
const option = computed<EChartsOption>(() => {
  const doom = css('--c-doom')
  return {
    grid: { left: 40, right: 12, top: 18, bottom: 26 },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: (ps: unknown) => {
      const d = props.days[(ps as { dataIndex: number }[])[0]!.dataIndex]!
      const total = d.appMin + d.webMin
      return `<b>${fmtShortDate(d.date)}</b> · ${fmtMinutes(total)}${total > props.limitMin ? ' · over your limit' : ''}<br>Phone apps ${fmtMinutes(d.appMin)}<br>Websites on the Mac ${fmtMinutes(d.webMin)}`
    } },
    xAxis: { type: 'category', data: props.days.map(d => (props.days.length <= 7 ? fmtShortDate(d.date).split(' ')[0] : fmtShortDate(d.date).replace(/^\w+ /, ''))), ...axis(), splitLine: { show: false } },
    yAxis: { type: 'value', ...axis(), max: (v: { max: number }) => Math.max(v.max, props.limitMin * 1.15), axisLabel: { ...axis().axisLabel, formatter: (v: number) => (v >= 60 ? `${Math.round(v / 6) / 10} h` : `${v} m`) } },
    series: [
      { name: 'Phone apps', type: 'bar', stack: 'd', barMaxWidth: 22, itemStyle: { color: doom }, data: props.days.map(d => d.appMin),
        markLine: { silent: true, symbol: 'none', lineStyle: { color: css('--text'), type: 'dashed' }, label: { formatter: `limit ${fmtMinutes(props.limitMin)}`, color: css('--text-muted'), position: 'insideEndTop' }, data: [{ yAxis: props.limitMin }] } },
      { name: 'Websites', type: 'bar', stack: 'd', barMaxWidth: 22, itemStyle: { color: doom, opacity: 0.45 }, data: props.days.map(d => d.webMin) },
    ],
  }
})
</script>

<template>
  <Echart :option="option" :height="220" />
</template>
