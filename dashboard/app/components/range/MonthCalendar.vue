<script setup lang="ts">
import type { RangeDay } from '~~/shared/types/insights'

// A Monday-first month grid. Each day: its number, the hours recorded, a photo from that day, where most of the
// day was spent away from home, and a thin stack of minutes by source. A cell opens that day.
const props = defineProps<{ days: RangeDay[]; today: string }>()

const DOWS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const STACK = [
  { key: 'coding', label: 'Coding', color: 'var(--c-coding)' },
  { key: 'music', label: 'Music', color: 'var(--c-music)' },
  { key: 'watching', label: 'Watching', color: 'var(--c-watch)' },
  { key: 'doom', label: 'Doom-scrolling', color: 'var(--c-doom)' },
] as const

// Days before the 1st and after the last, so the grid is whole weeks.
const lead = computed(() => (props.days.length ? (new Date(`${props.days[0]!.date}T00:00:00Z`).getUTCDay() + 6) % 7 : 0))
const trail = computed(() => (7 - ((lead.value + props.days.length) % 7)) % 7)

const stackOf = (d: RangeDay) => STACK.map(s => d.minutes[s.key] ?? 0)
const scale = computed(() => Math.max(1, ...props.days.map(d => stackOf(d).reduce((a, b) => a + b, 0))))
const hours = (d: RangeDay) => (d.recordedMinutes > 0 ? `${(d.recordedMinutes / 60).toFixed(1)} h` : '')
const dayNo = (d: RangeDay) => Number(d.date.slice(8))
const aria = (d: RangeDay) => [fmtLongDate(d.date), hours(d) && `${hours(d)} recorded`, d.mainPlace && `mostly at ${d.mainPlace}`].filter(Boolean).join(', ')
</script>

<template>
  <div>
    <div class="cal">
      <div v-for="w in DOWS" :key="w" class="cal-h">{{ w }}</div>
      <div v-for="n in lead" :key="`l${n}`" class="blank" aria-hidden="true" />
      <NuxtLink v-for="d in days" :key="d.date" class="cal-c" :class="{ off: d.date > today, now: d.date === today }" :to="{ path: '/timeline', query: { date: d.date } }" :aria-label="aria(d)">
        <span class="n">{{ dayNo(d) }}<span class="hrs">{{ hours(d) }}</span></span>
        <span v-if="d.photoId" class="th"><ImgTile :src="`/api/photos/${encodeURIComponent(d.photoId)}/thumbnail`" /></span>
        <span v-if="d.mainPlace" class="pl">{{ d.mainPlace }}</span>
        <span class="stack" aria-hidden="true">
          <span v-for="(s, i) in STACK" :key="s.key" :style="{ width: `${(stackOf(d)[i]! / scale) * 100}%`, background: s.color }" />
        </span>
      </NuxtLink>
      <div v-for="n in trail" :key="`t${n}`" class="blank" aria-hidden="true" />
    </div>
    <div class="legend" role="list" aria-label="Bar colours">
      <span v-for="s in STACK" :key="s.key" role="listitem"><i :style="{ background: s.color }" aria-hidden="true" />{{ s.label }}</span>
    </div>
  </div>
</template>

<style scoped>
.cal { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; margin-bottom: 10px; }
.cal-h { color: var(--text-muted); font-size: 11.5px; padding: 0 4px; }
.cal-c { background: var(--panel2); border: 1px solid var(--line); border-radius: 8px; padding: 6px; min-height: 112px; display: flex; flex-direction: column; gap: 5px; min-width: 0; color: var(--text); text-decoration: none; }
.cal-c:hover { border-color: var(--line2); }
.cal-c.now { border-color: var(--brand); }
.cal-c.off { opacity: .35; }
.n { font-size: 12px; font-weight: 600; display: flex; justify-content: space-between; gap: 4px; }
.hrs { font-weight: 400; color: var(--text-muted); }
.th { display: block; height: 38px; }
.pl { font-size: 11px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.stack { display: flex; height: 6px; border-radius: 3px; overflow: hidden; background: var(--panel); margin-top: auto; }
.stack > span { display: block; height: 100%; }
@media (max-width: 859.98px) {
  /* phone: seven narrow columns; the photo and place give way, and the hours drop under the number */
  .cal { gap: 3px; }
  .cal-c { min-height: 64px; padding: 4px; gap: 3px; }
  .n { flex-direction: column; gap: 0; }
  .hrs { font-size: 10px; }
  .th, .pl { display: none; }
}
</style>
