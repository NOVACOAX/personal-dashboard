<script setup lang="ts">
import { use } from 'echarts/core'
import { SVGRenderer } from 'echarts/renderers'
import { BarChart, CustomChart, GaugeChart, HeatmapChart, LineChart, PieChart } from 'echarts/charts'
import { CalendarComponent, GridComponent, LegendComponent, TooltipComponent, VisualMapComponent } from 'echarts/components'
import type { EChartsOption } from 'echarts'
import VChart from 'vue-echarts'

// Only the parts the dashboard uses, drawn as SVG (crisp, themeable, no canvas).
use([
  SVGRenderer, LineChart, BarChart, PieChart, GaugeChart, HeatmapChart, CustomChart,
  GridComponent, TooltipComponent, LegendComponent, CalendarComponent, VisualMapComponent,
])

const props = withDefaults(defineProps<{ option: EChartsOption; height?: number }>(), { height: 280 })
const { base } = useChartTheme()

// Shared look (font, tooltip, grid) under the caller's option. base() reads css(), which is
// tied to the theme version, so this recomputes on a theme change.
const merged = computed<EChartsOption>(() => {
  const b = base()
  return { ...b, ...props.option, tooltip: { ...(b.tooltip as object), ...(props.option.tooltip as object | undefined) } }
})

// Re-render when data-theme changes or, while following the system, when prefers-color-scheme flips.
let observer: MutationObserver | undefined
let media: MediaQueryList | undefined
onMounted(() => {
  observer = new MutationObserver(bumpChartTheme)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  media = window.matchMedia('(prefers-color-scheme: dark)')
  media.addEventListener('change', bumpChartTheme)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  media?.removeEventListener('change', bumpChartTheme)
})
</script>

<template>
  <div class="echart" :style="{ height: `${height}px` }">
    <ClientOnly>
      <VChart :option="merged" :init-options="{ renderer: 'svg' }" autoresize :update-options="{ notMerge: true }" style="height: 100%; width: 100%" />
      <template #fallback><div class="echart-wait" aria-hidden="true" /></template>
    </ClientOnly>
  </div>
</template>

<style scoped>
.echart { width: 100%; min-width: 0; }
.echart-wait { height: 100%; }
</style>
