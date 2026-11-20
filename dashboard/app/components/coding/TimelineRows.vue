<script setup lang="ts">
import type { CodingRow } from '~~/shared/types/coding'

// WakaTime's "today, by project / by language": one row per name with its spans across the 24 hours.
// Each span shows its times on hover; the row label carries the total, so colour is never the only cue.
const props = defineProps<{ rows: CodingRow[] }>()
const { slot } = useSlotColors()
const MAX_ROWS = 10
const shown = computed(() => props.rows.slice(0, MAX_ROWS))
const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const pos = (s: [number, number]) => ({ left: `${(s[0] / 1440) * 100}%`, width: `${Math.max(0.3, ((s[1] - s[0]) / 1440) * 100)}%` })
</script>

<template>
  <div class="tl">
    <div class="tl-row head" aria-hidden="true"><span /><div class="hrs"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div></div>
    <div v-for="r in shown" :key="r.name" class="tl-row">
      <span class="nm" :title="r.name"><b>{{ r.name }}</b> · {{ fmtSec(r.seconds) }}</span>
      <div class="track">
        <span v-for="(s, i) in r.spans" :key="i" class="blk" :style="{ ...pos(s), background: slot(r.slot) }" :title="`${r.name}: ${hhmm(s[0])}–${hhmm(s[1])}`" />
      </div>
    </div>
    <p v-if="rows.length > MAX_ROWS" class="m-0 text-[13px] text-muted-foreground more">and {{ rows.length - MAX_ROWS }} more</p>
  </div>
</template>

<style scoped>
.tl { display: flex; flex-direction: column; gap: 6px; }
.tl-row { display: grid; grid-template-columns: 170px minmax(0, 1fr); gap: 10px; align-items: center; font-size: 12px; }
.tl-row.head { color: var(--text-muted); font-size: 11px; }
.hrs { display: flex; justify-content: space-between; }
.nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--soft); }
.nm b { color: var(--text); font-weight: 500; }
.track { position: relative; height: 14px; background: var(--panel2); border-radius: 4px; overflow: hidden; }
.blk { position: absolute; top: 2px; bottom: 2px; border-radius: 2px; min-width: 2px; }
.more { margin-top: 0; }
@media (max-width: 859.98px) {
  .tl-row { grid-template-columns: 1fr; gap: 3px; }
  .tl-row.head > span:first-child { display: none; }
}
</style>
