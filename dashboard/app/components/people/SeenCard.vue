<script setup lang="ts">
import type { Profile } from '~/utils/people'

// Seen (spec §10.2): calendar events where a guest is one of their emails (newest first), then the places of photos
// together with counts. The first few show; the rest behind "Show all".
const props = defineProps<{ seen: Profile['seen'] }>()
const FEW = 6
const allEvents = ref(false)
const allPlaces = ref(false)
const events = computed(() => (allEvents.value ? props.seen.events : props.seen.events.slice(0, FEW)))
const places = computed(() => (allPlaces.value ? props.seen.places : props.seen.places.slice(0, FEW)))
const now = new Date()
</script>

<template>
  <Card title="Seen">
    <p v-if="!seen.events.length && !seen.places.length" class="m-0 text-[13px] text-muted-foreground">
      No calendar events or places with them yet.
    </p>
    <section v-if="seen.events.length" class="part">
      <h3>Calendar</h3>
      <ul>
        <li v-for="(e, i) in events" :key="i"><span class="t">{{ e.title || 'Untitled event' }}</span><span class="d">{{ dateLabel(e.start, now) }}</span></li>
      </ul>
      <UiButton v-if="seen.events.length > FEW" type="button" variant="ghost" size="sm" class="self-start" @click="allEvents = !allEvents">
        {{ allEvents ? 'Show fewer' : `Show all ${seen.events.length}` }}
      </UiButton>
    </section>
    <section v-if="seen.places.length" class="part">
      <h3>Places</h3>
      <ul>
        <li v-for="p in places" :key="p.place"><span class="t">{{ p.place }}</span><span class="d">{{ p.photos.toLocaleString('en-GB') }} photo{{ p.photos === 1 ? '' : 's' }}</span></li>
      </ul>
      <UiButton v-if="seen.places.length > FEW" type="button" variant="ghost" size="sm" class="self-start" @click="allPlaces = !allPlaces">
        {{ allPlaces ? 'Show fewer' : `Show all ${seen.places.length}` }}
      </UiButton>
    </section>
  </Card>
</template>

<style scoped>
.part { display: flex; flex-direction: column; gap: 6px; }
h3 { margin: 0; font-size: 12px; font-weight: 500; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em; }
ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
li { display: flex; gap: 12px; justify-content: space-between; align-items: baseline; }
.t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.d { flex: none; color: var(--text-muted); font-size: 12.5px; font-variant-numeric: tabular-nums; }
</style>
