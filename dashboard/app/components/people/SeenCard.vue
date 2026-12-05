<script setup lang="ts">
import type { Profile } from '~/utils/people'

// On your calendar together (people redesign §2): calendar events where a guest is one of their emails, newest
// first; the first few show, the rest behind "Show all". The page leaves it out when there are none.
const props = defineProps<{ events: Profile['seen']['events'] }>()
const FEW = 6
const all = ref(false)
const shown = computed(() => (all.value ? props.events : props.events.slice(0, FEW)))
const now = new Date()
</script>

<template>
  <Card title="On your calendar together" :more="events.length > FEW ? String(events.length) : undefined">
    <ul>
      <li v-for="(e, i) in shown" :key="i"><span class="t">{{ e.title || 'Untitled event' }}</span><span class="d">{{ dateLabel(e.start, now) }}</span></li>
    </ul>
    <UiButton v-if="events.length > FEW" type="button" variant="ghost" size="sm" class="self-start" @click="all = !all">
      {{ all ? 'Show fewer' : `Show all ${events.length}` }}
    </UiButton>
  </Card>
</template>

<style scoped>
ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
li { display: flex; gap: 12px; justify-content: space-between; align-items: baseline; }
.t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.d { flex: none; color: var(--text-muted); font-size: 12.5px; font-variant-numeric: tabular-nums; }
</style>
