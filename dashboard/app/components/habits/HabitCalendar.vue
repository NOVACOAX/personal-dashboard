<script setup lang="ts">
import type { HabitCard, HabitHistory } from '~~/shared/types/habits'
import type { CalendarCell } from '~/utils/habitCalendar'

// A habit's calendar over the page's range: Week (a row per week, Monday first, newest at the top; over six months a
// row per month) or List (newest day first). Statuses are the dashboard's. Clicking a day opens its dialog.
const props = defineProps<{ habit: HabitCard; history: HabitHistory | null; failed: boolean; from: string; to: string; phrase: string; selected: string | null }>()
const emit = defineEmits<{ day: [date: string] }>()
const view = ref<'week' | 'list'>('week')
const mode = computed(() => calendarMode(props.from, props.to))
const days = computed(() => props.history?.days ?? [])
const weeks = computed(() => calendarWeeks(days.value, props.from, props.to).reverse())
const months = computed(() => calendarMonths(days.value, props.from, props.to))
const list = computed(() => calendarList(days.value, props.history?.details ?? {}, props.habit.kind))
const WD = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
// A month of an earlier year than the range's end carries its year ("Nov 25"), so two Novembers are told apart.
const monthName = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]}${m.slice(0, 4) === props.to.slice(0, 4) ? '' : ` ${m.slice(2, 4)}`}`
const label = (c: CalendarCell) => `${fmtShortDate(c.date)}: ${STATUS_WORDS[c.status]}${c.status === 'none' ? '' : `, ${dayValueText(props.habit.kind, c)}`}`
const OPTIONS = [{ id: 'week', label: 'Week' }, { id: 'list', label: 'List' }] as const
</script>

<template>
  <div class="hcal" :style="{ '--hc': habitColor(habit) }">
    <div class="hcal-h">
      <b>Calendar <span class="muted font-normal">· {{ phrase }}</span></b>
      <Segmented :model-value="view" :options="OPTIONS" aria-label="Calendar view" small @update:model-value="v => (view = v as 'week' | 'list')" />
    </div>
    <LoadState :ready="!!history" :failed="failed && !history" what="this habit's days">
      <template v-if="view === 'week' && mode === 'weeks'">
        <div class="hcal-wk">
          <span />
          <span v-for="(w, i) in WD" :key="i" class="hcal-hd" aria-hidden="true">{{ w }}</span>
          <template v-for="w in weeks" :key="w.weekStart">
            <span class="hcal-wl">{{ fmtDayMonth(w.weekStart).replace(/ (\w{3})\w*$/, ' $1') }}</span>
            <template v-for="(c, j) in w.cells" :key="j">
              <button v-if="c" type="button" class="hcal-cell" :class="[`c-${c.status}`, { sel: c.date === selected }]" :aria-label="label(c)" :title="label(c)" @click="emit('day', c.date)">{{ Number(c.date.slice(8)) }}</button>
              <span v-else />
            </template>
          </template>
        </div>
      </template>
      <template v-else-if="view === 'week'">
        <div class="hcal-months">
          <div v-for="m in months" :key="m.month" class="hcal-mrow">
            <span class="hcal-wl">{{ monthName(m.month) }}</span>
            <template v-for="(c, j) in m.cells" :key="j">
              <button v-if="c" type="button" class="hcal-mcell" :class="`c-${c.status}`" :aria-label="label(c)" :title="label(c)" @click="emit('day', c.date)" />
              <span v-else />
            </template>
          </div>
        </div>
        <small class="muted">A row per month, newest at the top. Click a day for its details.</small>
      </template>
      <ul v-else class="hcal-list">
        <li v-for="d in list" :key="d.date">
          <button type="button" class="hcal-li" @click="emit('day', d.date)">
            <span class="muted">{{ fmtShortDate(d.date) }}</span><span>{{ d.text }}</span>
            <span class="hcal-pill" :class="d.status">{{ STATUS_WORDS[d.status] }}</span>
          </button>
        </li>
      </ul>
      <div v-if="view === 'week'" class="legend">
        <span><i class="c-met" />Met</span><span><i class="c-missed" />Missed</span><span><i class="c-notDue" />Not due</span><span><i class="c-open" />Today</span><span><i class="c-none" />No data yet</span>
      </div>
    </LoadState>
  </div>
</template>

<style scoped>
.hcal { display: flex; flex-direction: column; gap: 12px; }
.hcal-h { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.hcal-wk { display: grid; grid-template-columns: 52px repeat(7, minmax(0, 1fr)); gap: 5px; align-items: center; }
.hcal-hd { font-size: 11px; color: var(--text-muted); text-align: center; }
.hcal-wl { font-size: 11.5px; color: var(--text-muted); white-space: nowrap; }
.hcal-cell { aspect-ratio: 1; max-height: 42px; border-radius: 7px; display: grid; place-items: center; font: inherit; font-size: 11.5px; color: var(--soft); border: 0; padding: 0; cursor: pointer; }
.hcal-cell.c-met { color: var(--panel); font-weight: 500; }
.hcal-cell.sel { outline: 2px solid var(--text); outline-offset: 1px; }
.hcal-months { display: flex; flex-direction: column; gap: 5px; }
.hcal-mrow { display: grid; grid-template-columns: 46px repeat(31, minmax(0, 1fr)); gap: 2px; align-items: center; }
.hcal-mcell { height: 12px; border-radius: 2px; border: 0; padding: 0; cursor: pointer; }
.c-met { background: var(--hc); }
.c-missed { background: color-mix(in srgb, var(--hc) 16%, var(--panel2)); box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--hc) 55%, transparent); }
.c-notDue { background: var(--panel2); box-shadow: inset 0 0 0 1px var(--line); }
.c-open { background: linear-gradient(135deg, var(--hc) 50%, color-mix(in srgb, var(--hc) 16%, var(--panel2)) 50%); }
.c-none { background: repeating-linear-gradient(45deg, var(--panel2) 0 3px, transparent 3px 6px); box-shadow: inset 0 0 0 1px var(--line); }
.legend i { width: 10px; height: 10px; }
.hcal-list { list-style: none; margin: 0; padding: 0; }
.hcal-li { width: 100%; display: grid; grid-template-columns: 96px minmax(0, 1fr) auto; gap: 10px; padding: 8px 0; border: 0; border-bottom: 1px solid var(--line); background: none; font: inherit; font-size: 13px; color: inherit; text-align: left; align-items: center; cursor: pointer; }
.hcal-li:hover { background: var(--hover); }
.hcal-pill { font-size: 11.5px; padding: 1px 8px; border-radius: 99px; border: 1px solid var(--line2); color: var(--text-muted); white-space: nowrap; }
.hcal-pill.met { border-color: transparent; background: color-mix(in srgb, var(--hc) 18%, var(--panel)); color: var(--hc); font-weight: 500; }
.hcal-pill.missed { color: var(--bad); border-color: color-mix(in srgb, var(--bad) 40%, transparent); }
@media (max-width: 859.98px) {
  .hcal-wk { grid-template-columns: 44px repeat(7, minmax(0, 1fr)); gap: 4px; }
  .hcal-li { grid-template-columns: 82px minmax(0, 1fr) auto; }
  .hcal-mrow { grid-template-columns: 40px repeat(31, minmax(0, 1fr)); gap: 1px; }
}
</style>
