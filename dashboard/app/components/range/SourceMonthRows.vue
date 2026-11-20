<script setup lang="ts">
import type { RangeDay, RangeMinutes } from '~~/shared/types/insights'

// One row per source, one small cell per day. The darker the cell, the more time that day (against that source's
// busiest day), and each row carries its name and its total, so colour is never the only cue.
const props = defineProps<{ days: RangeDay[]; totals: RangeMinutes }>()

type Row = { key: string; label: string; color: string; of: (m: RangeMinutes) => number }
const ROWS: Row[] = [
  { key: 'coding', label: 'Coding', color: 'var(--c-coding)', of: m => m.coding ?? 0 },
  { key: 'music', label: 'Music', color: 'var(--c-music)', of: m => m.music ?? 0 },
  { key: 'watching', label: 'Watching', color: 'var(--c-watch)', of: m => m.watching ?? 0 },
  { key: 'screen', label: 'Screen time', color: 'var(--c-screen)', of: m => (m.mac ?? 0) + (m.iphone ?? 0) },
  { key: 'doom', label: 'Doom-scrolling', color: 'var(--c-doom)', of: m => m.doom ?? 0 },
  { key: 'reading', label: 'Reading', color: 'var(--c-read)', of: m => m.reading ?? 0 },
]

const rows = computed(() => ROWS.map((r) => {
  const values = props.days.map(d => r.of(d.minutes))
  const max = Math.max(...values, 0)
  return {
    ...r,
    total: r.of(props.totals),
    cells: props.days.map((d, i) => ({
      date: d.date,
      minutes: values[i]!,
      // 12% for the quietest day with any time, up to 100% on the busiest
      bg: values[i]! > 0 ? `color-mix(in srgb, ${r.color} ${Math.round(12 + (88 * values[i]!) / max)}%, var(--panel2))` : 'var(--panel2)',
    })),
  }
}))
const last = computed(() => props.days.length)
</script>

<template>
  <div class="rows-m">
    <div v-for="r in rows" :key="r.key" class="hm">
      <span class="name"><i :style="{ background: r.color }" aria-hidden="true" />{{ r.label }}</span>
      <div class="hm-row" :style="{ gridTemplateColumns: `repeat(${last}, minmax(0, 1fr))` }" role="img" :aria-label="`${r.label} by day: ${r.total ? fmtMinutes(r.total) : 'nothing'} in all`">
        <div v-for="c in r.cells" :key="c.date" :style="{ background: c.bg }" :title="`${fmtShortDate(c.date)}: ${c.minutes ? fmtMinutes(c.minutes) : 'nothing'}`" />
      </div>
      <span class="tot">{{ r.total ? fmtMinutes(r.total) : '—' }}</span>
    </div>
    <div class="hm axis" aria-hidden="true">
      <span />
      <div class="ends"><span>{{ days[0] ? Number(days[0].date.slice(8)) : '' }}</span><span>{{ days[last - 1] ? Number(days[last - 1]!.date.slice(8)) : '' }}</span></div>
      <span />
    </div>
  </div>
</template>

<style scoped>
.rows-m { display: flex; flex-direction: column; gap: 8px; }
.hm { display: grid; grid-template-columns: 124px minmax(0, 1fr) 70px; gap: 10px; align-items: center; }
.name { color: var(--text-muted); font-size: 12px; display: flex; align-items: center; gap: 7px; white-space: nowrap; overflow: hidden; }
.name i { width: 8px; height: 8px; border-radius: 2px; flex: none; }
.hm-row { display: grid; gap: 3px; }
.hm-row div { height: 18px; border-radius: 3px; }
.tot { text-align: right; color: var(--soft); font-size: 12px; white-space: nowrap; }
.axis { color: var(--text-muted); font-size: 11px; }
.ends { display: flex; justify-content: space-between; }
@media (max-width: 859.98px) {
  .hm { grid-template-columns: 78px minmax(0, 1fr) 54px; gap: 6px 8px; }
  .tot { font-size: 11px; }
  .name { font-size: 11.5px; }
  .hm-row { gap: 2px; }
}
</style>
