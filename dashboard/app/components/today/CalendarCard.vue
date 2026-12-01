<script setup lang="ts">
import type { TodayView } from '~~/shared/types/insights'

const props = defineProps<{ today: TodayView | null; failed: boolean }>()
const emit = defineEmits<{ changed: [] }>()
type Ev = TodayView['calendar'][number]
const sub = (e: Ev) => {
  if (e.location) return e.location
  return e.end ? fmtMinutes((Date.parse(e.end) - Date.parse(e.start)) / 60_000) : ''
}
const more = computed(() => (props.today ? `${props.today.calendar.length} ${props.today.calendar.length === 1 ? 'event' : 'events'}` : undefined))
</script>

<template>
  <Card title="Calendar" color="var(--c-cal)" :more="more">
    <LoadState :ready="!!today" :failed="failed" what="the calendar">
      <p v-if="!today?.calendar.length" class="m-0 text-[13px] text-muted-foreground">Nothing on the calendar for this day.</p>
      <div v-else class="feed">
        <div v-for="e in today.calendar" :key="`${e.start}-${e.title}`" class="feed-item">
          <time>{{ fmtClock(e.start) }}</time>
          <i aria-hidden="true" />
          <div class="t"><div>{{ e.title }}</div><div v-if="sub(e)">{{ sub(e) }}</div></div>
          <span class="d">{{ e.done ? 'done' : '' }}</span>
          <span class="q"><CalendarQuietToggle v-if="!e.done" :ev="e" :title="e.title" compact @changed="emit('changed')" /></span>
        </div>
      </div>
    </LoadState>
  </Card>
</template>

<style scoped>
.feed { display: flex; flex-direction: column; }
.feed-item { display: grid; grid-template-columns: 52px 10px minmax(0, 1fr) auto auto; gap: 10px; align-items: start; padding: 7px 0; border-bottom: 1px solid var(--line); }
.feed-item:last-child { border-bottom: 0; }
.feed-item time { color: var(--text-muted); font-size: 12px; }
.feed-item i { width: 10px; height: 10px; border-radius: 3px; margin-top: 4px; background: var(--c-cal); }
.feed-item .t { min-width: 0; overflow-wrap: anywhere; }
.feed-item .t div:last-child:not(:first-child) { color: var(--text-muted); font-size: 12px; }
.feed-item .d { color: var(--soft); font-size: 12px; }
.feed-item .q { margin-top: -6px; margin-bottom: -6px; }
</style>
