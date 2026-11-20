<script setup lang="ts">
import type { TodayView } from '~~/shared/types/insights'

const props = defineProps<{ today: TodayView | null; failed: boolean }>()
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
const total = computed(() => props.today?.tiles.find(t => t.key === 'coding')?.minutes ?? 0)
const projects = computed(() => (props.today?.coding.projects ?? []).slice(0, 5))
const max = computed(() => Math.max(1, ...projects.value.map(p => p.minutes)))
const c = computed(() => props.today?.coding)
const hasAny = computed(() => !!c.value && (c.value.projects.length > 0 || c.value.aiLines > 0 || c.value.humanLines > 0 || c.value.aiCost > 0))
</script>

<template>
  <Card title="Coding" color="var(--c-coding)" :more="today ? fmtMinutes(total) : undefined" to="/coding">
    <LoadState :ready="!!today" :failed="failed" what="coding">
      <p v-if="!hasAny" class="m-0 text-[13px] text-muted-foreground">No coding recorded on this day.</p>
      <template v-else-if="c">
        <div v-if="projects.length" class="rows">
          <BarRow v-for="p in projects" :key="p.name" :name="p.name" :value="fmtMinutes(p.minutes)" :pct="(p.minutes / max) * 100" color="var(--c-coding)" />
        </div>
        <div class="minis">
          <div class="mini"><span class="lbl">AI lines</span><span class="val">{{ compact.format(c.aiLines) }}</span></div>
          <div class="mini"><span class="lbl">Your lines</span><span class="val">{{ compact.format(c.humanLines) }}</span></div>
          <div class="mini"><span class="lbl">AI cost</span><span class="val">${{ c.aiCost.toFixed(2) }}</span></div>
        </div>
      </template>
    </LoadState>
  </Card>
</template>

<style scoped>
.minis { display: grid; grid-template-columns: repeat(auto-fit, minmax(84px, 1fr)); gap: 8px; }
.mini { background: var(--panel2); border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.mini .lbl { color: var(--text-muted); font-size: 12px; }
.mini .val { font-size: 18px; font-weight: 600; }
</style>
