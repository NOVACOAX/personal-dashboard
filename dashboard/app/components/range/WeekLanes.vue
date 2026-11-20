<script setup lang="ts">
import type { RangeDay, RangeStripKey } from '~~/shared/types/insights'

// One row per day (TimelineRange mockup): six thin strips across the 24 hours, a stacked bar of the day's
// minutes and a one-line summary. A row opens that day. Every colour has its name in the legend.
const props = defineProps<{ days: RangeDay[]; today: string }>()

const STRIPS: { key: RangeStripKey; label: string; color: string }[] = [
  { key: 'coding', label: 'Coding', color: 'var(--c-coding)' },
  { key: 'music', label: 'Music', color: 'var(--c-music)' },
  { key: 'watching', label: 'Watching', color: 'var(--c-watch)' },
  { key: 'doom', label: 'Doom-scrolling', color: 'var(--c-doom)' },
  { key: 'home', label: 'At home', color: 'color-mix(in srgb, var(--c-place) 45%, transparent)' },
  { key: 'away', label: 'Away from home', color: 'var(--c-place)' },
]
const STACK = STRIPS.filter(s => s.key !== 'away' && s.key !== 'home') as (typeof STRIPS[number] & { key: 'coding' | 'music' | 'watching' | 'doom' })[]

const stackMinutes = (d: RangeDay) => STACK.map(s => d.minutes[s.key] ?? 0)
// Bars share one scale, so a long day looks long next to a short one.
const scale = computed(() => Math.max(1, ...props.days.map(d => stackMinutes(d).reduce((a, b) => a + b, 0))))
const pct = (start: number, end: number) => ({ left: `${(start / 1440) * 100}%`, width: `${Math.max(0.5, ((end - start) / 1440) * 100)}%` })

const NONE = 'Nothing recorded'
function summary(d: RangeDay): string {
  if (d.date > props.today) return 'Not yet'
  const parts = [['Coding', d.minutes.coding], ['music', d.minutes.music]].flatMap(([name, m]) => (m ? [`${name} ${fmtMinutes(m as number)}`] : []))
  return parts.length ? parts.join(' · ') : NONE
}
const dayName = (d: RangeDay) => fmtShortDate(d.date).split(' ')[0]
const dayDate = (d: RangeDay) => fmtShortDate(d.date).split(' ').slice(1).join(' ')
</script>

<template>
  <div>
    <div class="legend" role="list" aria-label="Strip colours">
      <span v-for="s in STRIPS" :key="s.key" role="listitem"><i :style="{ background: s.color }" aria-hidden="true" />{{ s.label }}</span>
    </div>
    <div class="wk head" aria-hidden="true">
      <span />
      <div class="hrs"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>
      <span class="tot-h">Hours by source</span>
    </div>
    <NuxtLink v-for="d in days" :key="d.date" class="wk row" :to="{ path: '/timeline', query: { date: d.date } }" :aria-label="`Open ${dayName(d)} ${dayDate(d)}: ${summary(d)}`">
      <div class="day"><b>{{ dayName(d) }}</b><small>{{ dayDate(d) }}</small></div>
      <div class="track" aria-hidden="true">
        <div v-for="(s, i) in STRIPS" :key="s.key" class="sub" :style="{ top: `${3 + i * 8}px` }">
          <span v-for="(r, n) in d.strips[s.key] ?? []" :key="n" class="blk" :style="{ ...pct(r[0], r[1]), background: s.color }" />
        </div>
      </div>
      <div class="tot">
        <div class="stack" aria-hidden="true">
          <div v-for="(s, i) in STACK" :key="s.key" :style="{ width: `${(stackMinutes(d)[i]! / scale) * 100}%`, background: s.color }" />
        </div>
        <span :class="{ none: summary(d) === NONE || summary(d) === 'Not yet' }">{{ summary(d) }}</span>
      </div>
    </NuxtLink>
  </div>
</template>

<style scoped>
.wk { display: grid; grid-template-columns: 76px minmax(0, 1fr) 190px; gap: 12px; align-items: center; padding: 8px 6px; border-bottom: 1px solid var(--line); color: var(--text); text-decoration: none; border-radius: 6px; }
.wk.head { padding-top: 10px; padding-bottom: 2px; border-bottom: 0; color: var(--text-muted); font-size: 11px; }
.wk.row:hover { background: var(--hover); }
.hrs { display: flex; justify-content: space-between; }
.day { display: flex; flex-direction: column; }
.day small { color: var(--text-muted); font-size: 11.5px; }
.track { position: relative; height: 52px; background: var(--panel2); border-radius: 5px; overflow: hidden; }
.sub { position: absolute; left: 0; right: 0; height: 6px; }
.blk { position: absolute; top: 0; bottom: 0; border-radius: 2px; min-width: 2px; }
.tot { display: flex; flex-direction: column; gap: 4px; font-size: 11.5px; color: var(--soft); min-width: 0; }
.tot .none { color: var(--text-muted); }
.tot span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.stack { display: flex; height: 10px; border-radius: 3px; overflow: hidden; background: var(--panel2); }
.legend { margin-bottom: 4px; }
@media (max-width: 859.98px) {
  /* phone: the day label and the strips side by side; the stacked bar and summary go under them */
  .wk { grid-template-columns: 52px minmax(0, 1fr); gap: 6px 10px; }
  .wk .tot { grid-column: 1 / -1; }
  .tot-h { display: none; }
}
</style>
