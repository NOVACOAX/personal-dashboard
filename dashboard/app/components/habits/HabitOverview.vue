<script setup lang="ts">
import type { HabitCard, HabitHistory } from '~~/shared/types/habits'

// Every habit across the page's range, a square per day in its colour (the dashboard's statuses), so habits compare
// at a glance. Days met of days due on the right. Clicking a row opens that habit.
const props = defineProps<{ habits: HabitCard[]; histories: Record<number, HabitHistory>; failed: boolean; from: string; to: string; phrase: string }>()
const emit = defineEmits<{ open: [id: number] }>()
const rows = computed(() => props.habits.map((h) => {
  const hist = props.histories[h.id]
  const cells = calendarWeeks(hist?.days ?? [], props.from, props.to).flatMap(w => w.cells).filter(c => c !== null)
  return { h, ready: !!hist, cells, ...metOfDue(cells) }
}))
const n = computed(() => rows.value[0]?.cells.length ?? 0)
const ready = computed(() => props.habits.length > 0 && rows.value.every(r => r.ready))
</script>

<template>
  <Card title="Habit calendar" :more="phrase" sub="A square per day · days met of days due on the right">
    <LoadState :ready="ready" :failed="failed && !ready" what="the habit calendar">
      <div class="ov" :class="{ dense: n > 92 }">
        <button v-for="r in rows" :key="r.h.id" type="button" class="ov-row" :style="{ '--hc': habitColor(r.h) }" :aria-label="`${r.h.name}: met ${r.met} of ${r.due} days due. Open ${r.h.name}`" @click="emit('open', r.h.id)">
          <span class="ov-nm"><i aria-hidden="true" />{{ r.h.name }}</span>
          <span class="ov-cells" :style="{ gridTemplateColumns: `repeat(${r.cells.length}, minmax(0, 1fr))` }" aria-hidden="true">
            <span v-for="c in r.cells" :key="c.date" :class="`c-${c.status}`" :title="`${fmtShortDate(c.date)}: ${STATUS_WORDS[c.status]}`" />
          </span>
          <span class="ov-tot">{{ r.met }} of {{ r.due }}</span>
        </button>
        <div class="ov-axis" aria-hidden="true"><span /><span class="ov-ends"><span>{{ fmtDayMonth(from) }}</span><span>{{ fmtDayMonth(to) }}</span></span><span /></div>
      </div>
      <div class="legend" :style="{ '--hc': 'var(--text-muted)' }">
        <span><i class="c-met" />Met</span><span><i class="c-missed" />Missed</span><span><i class="c-notDue" />Not due</span><span><i class="c-none" />No data yet</span>
      </div>
    </LoadState>
  </Card>
</template>

<style scoped>
.ov { display: flex; flex-direction: column; gap: 4px; }
.ov-row, .ov-axis { display: grid; grid-template-columns: 130px minmax(0, 1fr) 64px; gap: 10px; align-items: center; }
.ov-row { font: inherit; color: inherit; background: none; border: 0; padding: 3px 0; border-radius: 6px; cursor: pointer; text-align: left; }
.ov-row:hover { background: var(--hover); }
.ov-nm { font-size: 12.5px; color: var(--soft); display: flex; gap: 7px; align-items: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ov-nm i { width: 8px; height: 8px; border-radius: 2px; background: var(--hc); flex: none; }
.ov-cells { display: grid; gap: 3px; }
.ov-cells span { height: 16px; border-radius: 3px; }
.dense .ov-cells { gap: 1px; }
.dense .ov-cells span { border-radius: 1px; }
.ov-tot { text-align: right; font-size: 12px; color: var(--soft); white-space: nowrap; }
.ov-axis { font-size: 11px; color: var(--text-muted); }
.ov-ends { display: flex; justify-content: space-between; }
.c-met { background: var(--hc); }
.c-missed { background: color-mix(in srgb, var(--hc) 16%, var(--panel2)); box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--hc) 55%, transparent); }
.c-notDue { background: var(--panel2); box-shadow: inset 0 0 0 1px var(--line); }
.c-open { background: linear-gradient(135deg, var(--hc) 50%, color-mix(in srgb, var(--hc) 16%, var(--panel2)) 50%); }
.c-none { background: repeating-linear-gradient(45deg, var(--panel2) 0 3px, transparent 3px 6px); box-shadow: inset 0 0 0 1px var(--line); }
.legend i { width: 10px; height: 10px; }
@media (max-width: 859.98px) {
  .ov-row, .ov-axis { grid-template-columns: 82px minmax(0, 1fr) 44px; gap: 6px; }
  .ov-cells { gap: 1.5px; }
  .ov-cells span { height: 14px; border-radius: 2px; }
}
</style>
