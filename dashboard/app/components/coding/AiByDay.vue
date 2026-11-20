<script setup lang="ts">
import type { EChartsOption } from 'echarts'
import type { CodingOverview } from '~~/shared/types/coding'

// Lines added (above the axis) and removed (below), AI against you, per day.
const props = defineProps<{ days: CodingOverview['aiByDay'] }>()
const { css, axis } = useChartTheme()
const KEYS = [
  { key: 'aiAdd', label: 'AI added', sign: 1, token: '--c-coding', opacity: 1 },
  { key: 'aiDel', label: 'AI removed', sign: -1, token: '--c-coding', opacity: 0.45 },
  { key: 'humanAdd', label: 'You added', sign: 1, token: '--c-music', opacity: 1 },
  { key: 'humanDel', label: 'You removed', sign: -1, token: '--c-music', opacity: 0.45 },
] as const
const colors = computed(() => KEYS.map(k => css(k.token)))
const option = computed<EChartsOption>(() => ({
  grid: { left: 44, right: 12, top: 12, bottom: 28 },
  tooltip: {
    trigger: 'axis', axisPointer: { type: 'shadow' },
    formatter: (ps: unknown) => {
      const list = ps as { seriesName: string; value: number; color: string; dataIndex: number }[]
      const d = props.days[list[0]?.dataIndex ?? 0]
      return `<b>${d ? fmtShortDate(d.date) : ''}</b><br>${list.map(p => `${p.seriesName} <b style="float:right;margin-left:16px">${compact(Math.abs(p.value))}</b>`).join('<br>')}`
    },
  },
  xAxis: { type: 'category', data: props.days.map(d => fmtShortDate(d.date)), ...axis(), splitLine: { show: false } },
  yAxis: { type: 'value', ...axis(), axisLabel: { ...axis().axisLabel, formatter: (v: number) => compact(Math.abs(v)) } },
  series: KEYS.map((k, i) => ({
    name: k.label, type: 'bar', stack: k.sign > 0 ? 'add' : 'del', barMaxWidth: 22,
    itemStyle: { color: colors.value[i], opacity: k.opacity }, data: props.days.map(d => k.sign * d[k.key]),
  })),
}))
</script>

<template>
  <div>
    <p v-if="!days.length" class="m-0 text-[13px] text-muted-foreground">No line counts in this range.</p>
    <template v-else>
      <Echart :option="option" :height="220" />
      <div class="legend" role="list" aria-label="Series">
        <span v-for="(k, i) in KEYS" :key="k.key" role="listitem"><i :style="{ background: colors[i], opacity: k.opacity }" aria-hidden="true" />{{ k.label }}</span>
      </div>
    </template>
  </div>
</template>
