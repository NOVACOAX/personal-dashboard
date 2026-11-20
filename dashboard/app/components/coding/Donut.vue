<script setup lang="ts">
import type { EChartsOption } from 'echarts'
import type { Named } from '~~/shared/types/coding'
import { DONUT_RADIUS, PIE_RADIUS } from '~/utils/charts'

// A donut (or pie) of named values: the top seven get palette colours by rank, the rest fold into "Other".
// `slots` gives entities with saved colours (languages) their own colour instead of a rank colour.
const props = withDefaults(defineProps<{ items: Named[]; pie?: boolean; slots?: Record<string, number | null>; unit?: 'time' | 'lines' | 'usd'; height?: number }>(), { pie: false, unit: 'time', height: 200 })
const { slot, rank, other } = useSlotColors()
const TOP = 7
const fmt = (v: number) => (props.unit === 'time' ? fmtSec(v) : props.unit === 'usd' ? usd(v) : `${compact(v)} lines`)
const rows = computed(() => {
  const list = props.items.filter(i => i.seconds > 0)
  const top = list.slice(0, TOP).map((i, n) => ({ name: i.name, value: i.seconds, color: props.slots ? slot(props.slots[i.name]) : rank(n) }))
  const rest = list.slice(TOP).reduce((s, i) => s + i.seconds, 0)
  return rest > 0 ? [...top, { name: 'Other', value: rest, color: other() }] : top
})
const total = computed(() => rows.value.reduce((s, r) => s + r.value, 0))
const option = computed<EChartsOption>(() => ({
  tooltip: {
    trigger: 'item',
    formatter: (p: unknown) => {
      const x = p as { name: string; value: number; percent: number }
      return `${x.name}<br><b>${fmt(x.value)}</b> · ${x.percent}%`
    },
  },
  series: [{
    type: 'pie',
    radius: [...(props.pie ? PIE_RADIUS : DONUT_RADIUS)],
    center: ['50%', '50%'],
    label: { show: false },
    data: rows.value.map(r => ({ name: r.name, value: r.value, itemStyle: { color: r.color } })),
  }],
}))
</script>

<template>
  <div class="donut">
    <p v-if="!rows.length" class="m-0 text-[13px] text-muted-foreground">Nothing in this range.</p>
    <template v-else>
      <Echart :option="option" :height="height" />
      <ul class="dl" aria-label="Breakdown">
        <li v-for="r in rows" :key="r.name"><i :style="{ background: r.color }" aria-hidden="true" /><span class="n">{{ r.name }}</span><span class="v">{{ fmt(r.value) }} · {{ Math.round((r.value / total) * 100) }}%</span></li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.donut { display: flex; flex-direction: column; gap: 8px; }
.dl { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
.dl li { display: flex; align-items: center; gap: 6px; font-size: 12px; min-width: 0; }
.dl li i { width: 9px; height: 9px; border-radius: 2px; flex: none; }
.n { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.v { color: var(--text-muted); margin-left: auto; white-space: nowrap; }
</style>
