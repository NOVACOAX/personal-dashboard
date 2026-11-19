<script setup lang="ts">
import type { EChartsOption } from 'echarts'
import { packFiles } from '~/utils/pack'

// Files bubble chart: one circle per file (area = time), packed so none overlap. A circle big enough
// for it carries the file name; the tooltip gives the full path and time.
const props = defineProps<{ files: { path: string; seconds: number }[]; color: string; height?: number }>()
const { css } = useChartTheme()
const el = ref<HTMLElement>()
const width = ref(800)
let ro: ResizeObserver | undefined
onMounted(() => {
  if (!el.value) return
  width.value = el.value.clientWidth || 800
  ro = new ResizeObserver(() => { width.value = el.value?.clientWidth || width.value })
  ro.observe(el.value)
})
onBeforeUnmount(() => ro?.disconnect())

const h = computed(() => props.height ?? 360)
const circles = computed(() => packFiles(props.files, width.value, h.value))
const option = computed<EChartsOption>(() => ({
  tooltip: {
    trigger: 'item',
    confine: true,
    extraCssText: 'max-width:360px;white-space:normal;box-shadow:0 8px 24px rgb(0 0 0 / 25%);border-radius:8px;',
    formatter: (p: unknown) => {
      const c = circles.value[(p as { dataIndex: number }).dataIndex]
      return c ? `<span style="word-break:break-all">${c.path}</span><br><b>${fmtSec(c.seconds)}</b>` : ''
    },
  },
  xAxis: { show: false, min: 0, max: width.value },
  yAxis: { show: false, min: 0, max: h.value, inverse: true },
  grid: { left: 0, right: 0, top: 0, bottom: 0 },
  series: [{
    type: 'custom',
    coordinateSystem: 'cartesian2d',
    data: circles.value.map(c => [c.x, c.y, c.r]),
    renderItem: (params: unknown, api: unknown) => {
      const a = api as { value: (i: number) => number; coord: (v: [number, number]) => [number, number]; size: (v: [number, number]) => [number, number] }
      const [cx, cy] = a.coord([a.value(0), a.value(1)])
      const r = a.size([a.value(2), 0])[0]
      const label = circles.value[(params as { dataIndex: number }).dataIndex]?.label ?? ''
      const showText = r > 28
      return {
        type: 'group',
        children: [
          { type: 'circle', shape: { cx, cy, r }, style: { fill: props.color, opacity: 0.85, stroke: css('--panel'), lineWidth: 1 } },
          ...(showText
            ? [{ type: 'text', style: { x: cx, y: cy, text: label, fill: '#ffffff', align: 'center', verticalAlign: 'middle', fontSize: Math.max(10, Math.min(13, r / 4)), width: r * 1.8, overflow: 'truncate', fontFamily: css('--font') } }]
            : []),
        ],
      }
    },
  }],
}) as EChartsOption)
</script>

<template>
  <div ref="el">
    <Echart :option="option" :height="h" />
  </div>
</template>
