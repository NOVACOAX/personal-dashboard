<script setup lang="ts">
import type { UpcomingView } from '~~/shared/types/upcoming'

// Coming up: the seven days after today, with calendar events and the openGym plan's workouts. A quick glance:
// each day shows its workout and up to three events; "+N more" opens that day in place. Fetched once, not each minute.
const props = defineProps<{ date: string }>()
const { data, error } = useFetch<UpcomingView>('/api/upcoming', { server: false, lazy: true, query: computed(() => ({ date: props.date })) })
// After midnight the old week isn't shown under the new date.
const view = computed(() => (data.value?.from === shiftDate(props.date, 1) ? data.value : null))

const open = ref(new Set<string>())
function toggle(date: string) {
  const next = new Set(open.value)
  if (!next.delete(date)) next.add(date)
  open.value = next
}

const days = computed(() => (view.value?.days ?? []).map(d => ({ date: d.date, label: upcomingDayLabel(d.date), ...upcomingRows(d, open.value.has(d.date)) })))
const more = computed(() => {
  const n = view.value?.perWeek
  return n ? `${n} ${n === 1 ? 'workout' : 'workouts'} a week` : undefined
})
</script>

<template>
  <Card title="Coming up" color="var(--c-cal)" :more="more">
    <LoadState :ready="!!view" :failed="!!error && !view" what="the days ahead">
      <div class="cu">
        <ol class="week">
          <li v-for="d in days" :key="d.date" class="day">
            <NuxtLink class="label" :to="{ path: '/', query: { date: d.date } }" :aria-label="fmtLongDate(d.date)">
              <span class="wd">{{ d.label.weekday }}</span><span class="dn">{{ d.label.day }}</span>
            </NuxtLink>
            <div :id="`cu-${d.date}`" class="lines">
              <p v-if="!d.lines.length" class="none">—</p>
              <div v-for="(l, i) in d.lines" :key="i" class="line" :class="l.kind">
                <time v-if="l.when">{{ l.when }}</time>
                <i aria-hidden="true" />
                <span class="title">{{ l.title }}</span>
                <span v-if="l.sub" class="sub">{{ l.sub }}</span>
              </div>
              <UiButton
                v-if="d.hidden || open.has(d.date)" type="button" variant="ghost" size="sm" class="toggle"
                :aria-expanded="open.has(d.date)" :aria-controls="`cu-${d.date}`" @click="toggle(d.date)"
              >
                {{ open.has(d.date) ? 'Show less' : `+${d.hidden} more` }}
              </UiButton>
            </div>
          </li>
        </ol>
      </div>
    </LoadState>
  </Card>
</template>

<style scoped>
.cu { container-type: inline-size; }
.week { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.day { display: grid; grid-template-columns: 40px minmax(0, 1fr); gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--line); }
.day:last-child { border-bottom: 0; }
.label { display: flex; flex-direction: column; align-items: flex-start; color: inherit; text-decoration: none; line-height: 1.15; }
.label:hover .dn { text-decoration: underline; }
.wd { font-size: 12px; color: var(--text-muted); }
.dn { font-size: 17px; font-weight: 600; }
.lines { min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.none { margin: 0; color: var(--soft); font-size: 13px; }
.line {
  display: grid; grid-template-columns: 44px 8px minmax(0, 1fr); grid-template-areas: "when dot title" ". . sub";
  column-gap: 8px; align-items: baseline; font-size: 13px;
}
.line time { grid-area: when; color: var(--text-muted); font-size: 12px; }
.line i { grid-area: dot; width: 8px; height: 8px; border-radius: 2px; background: var(--c-cal); align-self: center; }
.line.workout i { background: var(--c-workout); }
.line .title { grid-area: title; min-width: 0; overflow-wrap: anywhere; }
.line.workout .title { font-weight: 500; }
.line .sub { grid-area: sub; min-width: 0; overflow-wrap: anywhere; color: var(--text-muted); font-size: 12px; }
.toggle { align-self: flex-start; height: auto; min-height: 32px; padding: 2px 8px; margin-left: -8px; font-size: 12.5px; color: var(--text-muted); }

/* Wide: the week as seven columns, day number on top, time above each title. */
@container (min-width: 760px) {
  .week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
  .day { display: flex; flex-direction: column; gap: 8px; padding: 0 10px; border-bottom: 0; border-left: 1px solid var(--line); }
  .day:first-child { border-left: 0; padding-left: 0; }
  .label { flex-direction: row; align-items: baseline; gap: 6px; }
  .line { grid-template-columns: 8px minmax(0, 1fr); grid-template-areas: "dot when" ". title" ". sub"; column-gap: 6px; }
  .line:not(:has(time)) { grid-template-areas: "dot title" ". sub"; }
}
@media (max-width: 859.98px) {
  .toggle { min-height: 44px; }
}
</style>
