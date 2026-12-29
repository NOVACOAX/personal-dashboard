<script setup lang="ts">
import { BookOpen } from 'lucide-vue-next'
import type { DayView } from '~~/shared/types/insights'
import { LANE_LABELS, laneColor } from '~/utils/lanes'
import type { TrailPoint } from '~/utils/mapTrail'
import { fmtDistance, whileHere, type Selection } from '~/utils/timelineSelect'
import type { QuietState } from '~/utils/reminders'

// What was picked on the lanes, in the feed or on the map. A photo cluster also gets "while here" (distance,
// songs, time off the phone), worked out here from the day's trail and lanes, and a link into Immich.
const props = defineProps<{
  selection: Selection | null
  day: DayView
  date: string
  trail: TrailPoint[]
  /** False while the trail loads or when it failed: distance is then not claimed. */
  trailOk: boolean
  people: { id: string; name: string; personId?: number | null }[] | null
  immich: string | null
}>()

const SHOWN = 12
const clockOf = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const personThumb = (id: string) => `/api/people/${encodeURIComponent(id)}/thumbnail`
const profileLink = (personId?: number | null) => (personId ? `/people/${personId}` : undefined)
const placesLink = computed(() => `/places?from=${props.date}&to=${props.date}`)
const hasPhoneData = computed(() => props.day.lanes.some(l => (l.key === 'iphone' || l.key === 'android') && l.blocks.length > 0))

const named = (counts: { id: string; count?: number }[]) => {
  const byId = new Map((props.people ?? []).map(p => [p.id, p]))
  return counts.flatMap(c => (byId.has(c.id) ? [{ id: c.id, name: byId.get(c.id)!.name, count: c.count, to: profileLink(byId.get(c.id)!.personId) }] : []))
}

// A calendar event picked on the lanes or in the list: whether it counts for reminders and is marked quiet.
const calendarEventId = computed(() => {
  const s = props.selection
  if (s?.kind === 'block' && s.lane === 'calendar') return s.block.eventId ?? null
  if (s?.kind === 'feed' && s.item.lane === 'calendar') return s.item.refs[0]?.id ?? null
  return null
})
const { data: quietState, refresh: refreshQuiet } = useFetch<QuietState>('/api/calendar/quiet', {
  query: computed(() => ({ id: calendarEventId.value ?? 0 })),
  immediate: false, server: false, watch: false,
})
watch(calendarEventId, (id) => { if (id) void refreshQuiet(); else quietState.value = undefined }, { immediate: true })

const panel = computed(() => {
  const s = props.selection
  if (!s) return null
  // A journal entry: its time and mood up top, its first line as the title.
  if (s.kind === 'block' && s.lane === 'journal') return { title: s.block.label, color: laneColor(s.lane), more: [clockOf(s.block.start), s.block.detail].filter(Boolean).join(' · ') }
  if (s.kind === 'block') return { title: s.block.label, color: laneColor(s.lane), more: s.block.pin ? clockOf(s.block.start) : `${clockOf(s.block.start)}–${clockOf(s.block.end)}` }
  if (s.kind === 'feed') return { title: s.item.title, color: laneColor(s.item.lane), more: fmtClock(s.item.at) }
  if (s.kind === 'stay') return { title: s.stay.name, color: 'var(--c-place)', more: s.stay.running ? `Since ${fmtClock(s.stay.start)}` : `${fmtClock(s.stay.start)}–${fmtClock(s.stay.end)}` }
  const n = s.cluster.photoIds.length
  return { title: `${n} ${n === 1 ? 'photo' : 'photos'}`, color: 'var(--c-photo)', more: `${fmtClock(s.cluster.start)}–${fmtClock(s.cluster.end)}` }
})

const here = computed(() => (props.selection?.kind === 'cluster' ? whileHere(props.day, props.trail, props.selection.cluster) : null))
const clusterFaces = computed(() => (props.selection?.kind === 'cluster' ? named(props.selection.cluster.people).sort((a, b) => (b.count ?? 0) - (a.count ?? 0)) : []))
const feedFaces = computed(() => (props.selection?.kind === 'feed' ? named((props.selection.item.personIds ?? []).map(id => ({ id }))) : []))
const immichLink = computed(() => {
  const s = props.selection
  if (s?.kind !== 'cluster' || !props.immich) return null
  return `${props.immich.replace(/\/+$/, '')}/photos/${encodeURIComponent(s.cluster.photoIds[0]!)}`
})
</script>

<template>
  <Card :title="panel?.title ?? 'Selected item'" :color="panel?.color" :more="panel?.more" aria-live="polite">
    <EmptyState v-if="!selection || !panel" title="Nothing picked" text="Click a block or photo pin on the lanes, an entry in the list, or a place or photo group on the map." />

    <template v-else-if="selection.kind === 'block'">
      <dl class="kv">
        <dt>Source</dt><dd>{{ LANE_LABELS[selection.lane] }}</dd>
        <template v-if="selection.block.pin"><dt>Time</dt><dd>{{ clockOf(selection.block.start) }}</dd></template>
        <template v-else>
          <dt>Time</dt><dd>{{ clockOf(selection.block.start) }}–{{ clockOf(selection.block.end) }}</dd>
          <dt>Duration</dt><dd>{{ fmtMinutes(selection.block.end - selection.block.start) }}</dd>
        </template>
        <template v-if="selection.block.detail"><dt>{{ selection.lane === 'journal' ? 'Mood' : 'Detail' }}</dt><dd>{{ selection.block.detail }}</dd></template>
      </dl>
      <p v-if="selection.block.book" class="book"><BookOpen :size="14" aria-hidden="true" />From a book note or highlight</p>
      <CalendarQuietToggle v-if="calendarEventId && quietState" :ev="quietState" :title="selection.block.label" @changed="refreshQuiet()" />
      <p v-if="selection.block.doom" class="note"><i class="d" aria-hidden="true" />Counts as doom-scrolling: this app or site is on your doom list (Settings).</p>
    </template>

    <template v-else-if="selection.kind === 'feed'">
      <dl class="kv">
        <dt>Source</dt><dd>{{ LANE_LABELS[selection.item.lane] }}</dd>
        <dt>Time</dt><dd>{{ fmtClock(selection.item.at) }}</dd>
        <template v-if="selection.item.minutes"><dt>Duration</dt><dd>{{ fmtMinutes(selection.item.minutes) }}</dd></template>
        <template v-if="selection.item.sub"><dt>Detail</dt><dd>{{ selection.item.sub }}</dd></template>
      </dl>
      <div v-if="selection.item.photoIds?.length" class="photos">
        <div v-for="(id, i) in selection.item.photoIds.slice(0, SHOWN)" :key="id" class="ph"><MediaPhotoTile :ids="selection.item.photoIds" :index="i" :videos="day.photos.videos" /></div>
      </div>
      <p v-if="(selection.item.photoIds?.length ?? 0) > SHOWN" class="rest">+{{ selection.item.photoIds!.length - SHOWN }} more</p>
      <CalendarQuietToggle v-if="calendarEventId && quietState" :ev="quietState" :title="selection.item.title" @changed="refreshQuiet()" />
      <div v-if="feedFaces.length" class="faces"><FaceChip v-for="f in feedFaces" :key="f.id" :src="personThumb(f.id)" :name="f.name" :to="f.to" /></div>
    </template>

    <template v-else-if="selection.kind === 'stay'">
      <dl class="kv">
        <dt>Arrived</dt><dd>{{ fmtClock(selection.stay.start) }}</dd>
        <dt>Left</dt><dd>{{ selection.stay.running ? 'Still here' : fmtClock(selection.stay.end) }}</dd>
        <dt>Time there</dt><dd>{{ fmtMinutes(selection.stay.minutes) }}</dd>
      </dl>
      <p v-if="selection.stay.isHome"><span class="tag">Home</span></p>
      <NuxtLink v-if="selection.stay.placeId === null" class="link" :to="placesLink">Name this place</NuxtLink>
    </template>

    <template v-else>
      <div class="photos">
        <div v-for="(id, i) in selection.cluster.photoIds.slice(0, SHOWN)" :key="id" class="ph"><MediaPhotoTile :ids="selection.cluster.photoIds" :index="i" :videos="day.photos.videos" /></div>
      </div>
      <p v-if="selection.cluster.photoIds.length > SHOWN" class="rest">+{{ selection.cluster.photoIds.length - SHOWN }} more</p>
      <div v-if="clusterFaces.length" class="faces"><FaceChip v-for="f in clusterFaces" :key="f.id" :src="personThumb(f.id)" :name="f.name" :count="f.count" :to="f.to" /></div>
      <dl class="kv">
        <dt>Place</dt><dd>{{ selection.cluster.place ?? 'Unnamed spot' }}</dd>
        <dt>While here</dt>
        <dd v-if="!here">Too short a visit to say.</dd>
        <dd v-else class="here">
          <span v-if="!trailOk">Distance not available (the trail didn't load).</span>
          <span v-else-if="here.distanceM === null">No location trail for this time.</span>
          <span v-else>Walked {{ fmtDistance(here.distanceM) }}</span>
          <span>{{ here.songs ? `${here.songs} ${here.songs === 1 ? 'song' : 'songs'}` : 'No songs' }}</span>
          <span v-if="hasPhoneData">No phone for {{ fmtMinutes(here.phoneFreeMin) }}</span>
          <span v-else>No iPhone screen time recorded this day.</span>
        </dd>
        <template v-if="immichLink"><dt>Open in</dt><dd><a class="link" :href="immichLink" target="_blank" rel="noopener noreferrer">Immich</a></dd></template>
      </dl>
    </template>
  </Card>
</template>

<style scoped>
.kv { margin: 0; display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 4px 12px; font-size: 12.5px; }
.kv dt { color: var(--text-muted); }
.kv dd { margin: 0; overflow-wrap: anywhere; }
.here { display: flex; flex-direction: column; gap: 2px; }
.book { margin: 8px 0 0; display: flex; align-items: center; gap: 6px; color: var(--text-muted); font-size: 12.5px; }
.photos { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
.ph { aspect-ratio: 1; min-width: 0; }
.rest { margin: 0; color: var(--text-muted); font-size: 12px; }
p { margin: 0; }
.note { color: var(--text-muted); font-size: 12.5px; display: flex; gap: 8px; align-items: baseline; }
.note .d { width: 9px; height: 9px; border-radius: 2px; background: var(--c-doom); flex: none; }
.link { color: var(--brand); }
</style>
