<script setup lang="ts">
import type { HeatCell } from '~~/shared/types/screentime'

// "When you use screens": average minutes per weekday and hour; the red share is doom-scrolling.
const props = defineProps<{ cells: HeatCell[] }>()
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const max = computed(() => Math.max(1, ...props.cells.map(c => c.minutes)))
const rows = computed(() => DAYS.map((d, i) => ({ d, cells: props.cells.filter(c => c.weekday === i).sort((a, b) => a.hour - b.hour) })))
function bg(c: HeatCell) {
  if (!c.minutes) return 'var(--panel2)'
  const pct = Math.round(15 + (c.minutes / max.value) * 85)
  const doomy = c.doomMinutes / c.minutes > 0.3
  return `color-mix(in srgb, var(${doomy ? '--c-doom' : '--c-screen'}) ${pct}%, var(--panel2))`
}
const title = (d: string, c: HeatCell) => `${d} ${String(c.hour).padStart(2, '0')}:00 · ${fmtMinutes(c.minutes)} on average${c.doomMinutes ? `, ${fmtMinutes(c.doomMinutes)} doom-scrolling` : ''}`
</script>

<template>
  <div class="scroll">
    <div class="wh" role="table" aria-label="Average minutes per weekday and hour">
      <div class="hrow" role="row"><span role="columnheader" /><span v-for="h in 24" :key="h" role="columnheader" class="h">{{ (h - 1) % 3 === 0 ? String(h - 1).padStart(2, '0') : '' }}</span></div>
      <div v-for="r in rows" :key="r.d" class="hrow" role="row">
        <span class="d" role="rowheader">{{ r.d }}</span>
        <span v-for="c in r.cells" :key="c.hour" class="c" role="cell" :style="{ background: bg(c) }" :title="title(r.d, c)" :aria-label="title(r.d, c)" />
      </div>
    </div>
    <div class="legend"><span><i style="background: var(--c-screen)" />Screen time</span><span><i style="background: var(--c-doom)" />Mostly doom-scrolling</span></div>
  </div>
</template>

<style scoped>
.wh { display: flex; flex-direction: column; gap: 3px; min-width: 520px; }
.hrow { display: grid; grid-template-columns: 34px repeat(24, minmax(0, 1fr)); gap: 3px; align-items: center; }
.h, .d { color: var(--text-muted); font-size: 10.5px; }
.c { height: 16px; border-radius: 3px; }
.legend { margin-top: 8px; }
</style>
