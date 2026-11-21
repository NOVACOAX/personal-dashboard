<script setup lang="ts">
import type { StayView } from '~~/shared/types/insights'
import type { UnnamedPlace } from '~/utils/placesPage'

// "Places you went": saved places by time spent (with "This is home"), then spots with no name yet, each with a
// box to name it. Unnamed spots come from the stays, grouped by 150 m, so a name covers exactly what it lists.
type Named = { placeId: number | null; name: string; minutes: number; visits: number; lastAt: string; isHome: boolean }
const props = defineProps<{ named: Named[]; unnamed: UnnamedPlace[]; stays: StayView[]; picked?: string | null }>()
const emit = defineEmits<{ changed: []; focus: [spot: { lat: number; lon: number } | null] }>()
const openRow = ref<string | null>(null)

// Which spot the map rings: the row under the pointer, else the row being named (focus inside it), else the open one.
type Spot = { lat: number; lon: number }
const spotOfPlace = (id: number): Spot | null => { const s = props.stays.find(x => x.placeId === id); return s ? { lat: s.lat, lon: s.lon } : null }
const hovered = ref<Spot | null>(null)
const focused = ref<Spot | null>(null)
const opened = computed<Spot | null>(() => {
  const k = openRow.value
  if (!k) return null
  if (k.startsWith('p')) return spotOfPlace(Number(k.slice(1)))
  const u = props.unnamed.find(x => `u${x.lat},${x.lon}` === k)
  return u ? { lat: u.lat, lon: u.lon } : null
})
watch(() => hovered.value ?? focused.value ?? opened.value, s => emit('focus', s))
// A dot clicked on the map opens its row and scrolls it into view.
const listEl = ref<HTMLElement | null>(null)
watch(() => props.picked, (k) => {
  if (!k) return
  openRow.value = k
  nextTick(() => listEl.value?.querySelector(`[data-row="${CSS.escape(k)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
})

// Each row's visits in the range, behind a "Visits" toggle, each with "Hide this visit".
const visitsOfPlace = (id: number) => props.stays.filter(s => s.placeId === id).sort((a, b) => b.start.localeCompare(a.start))
const visitsOfSpot = (u: UnnamedPlace) => props.stays.filter(s => u.stayIds.includes(s.id)).sort((a, b) => b.start.localeCompare(a.start))
const when = (s: StayView) => `${fmtShortDate(localDateOf(s.start))} ${fmtClock(s.start)}–${fmtClock(s.end)}`
async function hide(s: StayView) {
  try {
    const { hiddenId } = await $fetch<{ hiddenId: number }>(`/api/places/stays/${s.id}/hide`, { method: 'POST' })
    notify('ok', 'Visit hidden', {
      undo: async () => {
        try { await $fetch(`/api/places/hidden/${hiddenId}`, { method: 'DELETE' }); emit('changed') } catch (e) { notify('error', errorText(e)) }
      },
    })
    emit('changed')
  } catch (e) { notify('error', errorText(e)) }
}

const SHOWN = 12
const saved = computed(() => props.named.filter(p => p.placeId !== null))
const busy = ref<number | null>(null)

const visits = (n: number) => `${n} ${n === 1 ? 'visit' : 'visits'}`
const last = (iso: string) => {
  const d = localDateOf(iso)
  return d === todayLocal() ? 'Today' : `Last ${fmtShortDate(d)}`
}

async function makeHome(id: number) {
  busy.value = id
  try {
    await $fetch(`/api/places/${id}`, { method: 'PATCH', body: { isHome: true } })
    notify('ok', 'Home set')
    emit('changed')
  } catch {
    notify('error', 'Couldn\'t set home. Try again.')
  } finally {
    busy.value = null
  }
}
</script>

<template>
  <div>
    <EmptyState v-if="!saved.length && !unnamed.length" title="No places in this range" text="Places appear once a phone has sent its location and stayed somewhere a while." />
    <ul v-else ref="listEl" class="pl">
      <li
        v-for="p in saved.slice(0, SHOWN)" :key="`p${p.placeId}`" class="pl-row" :class="{ 'pl-open': openRow === `p${p.placeId}` }" :data-row="`p${p.placeId}`"
        @mouseenter="hovered = spotOfPlace(p.placeId!)" @mouseleave="hovered = null" @focusin="focused = spotOfPlace(p.placeId!)" @focusout="focused = null"
      >
        <div class="l">
          <span class="n">{{ p.name }} <span v-if="p.isHome" class="tag">Home</span></span>
          <span class="s">{{ last(p.lastAt) }}</span>
        </div>
        <div class="r">
          <span>{{ fmtMinutes(p.minutes) }}</span>
          <small>{{ visits(p.visits) }}</small>
        </div>
        <div class="pl-acts">
          <UiButton v-if="!p.isHome" type="button" variant="outline" size="sm" class="home" :disabled="busy !== null" @click="makeHome(p.placeId!)">{{ busy === p.placeId ? 'Saving…' : 'This is home' }}</UiButton>
          <UiButton type="button" variant="link" size="sm" class="pl-toggle" :aria-expanded="openRow === `p${p.placeId}`" @click="openRow = openRow === `p${p.placeId}` ? null : `p${p.placeId}`">Visits</UiButton>
        </div>
        <ul v-if="openRow === `p${p.placeId}`" class="pl-visits">
          <li v-for="v in visitsOfPlace(p.placeId!)" :key="v.id"><span>{{ when(v) }}</span><small>{{ fmtMinutes(v.minutes) }}</small><IconButton label="Hide this visit" icon="EyeOff" variant="ghost" class="pl-hide" @click="hide(v)" /></li>
        </ul>
      </li>
      <li
        v-for="u in unnamed.slice(0, SHOWN)" :key="`u${u.lat},${u.lon}`" class="pl-row un" :class="{ 'pl-open': openRow === `u${u.lat},${u.lon}` }" :data-row="`u${u.lat},${u.lon}`"
        @mouseenter="hovered = { lat: u.lat, lon: u.lon }" @mouseleave="hovered = null" @focusin="focused = { lat: u.lat, lon: u.lon }" @focusout="focused = null"
      >
        <div class="l">
          <span class="n">Unnamed place</span>
          <span class="s">Near {{ u.town }} · {{ visits(u.visits) }}</span>
        </div>
        <div class="r">
          <span>{{ fmtMinutes(u.minutes) }}</span>
          <small>{{ last(u.lastAt) }}</small>
        </div>
        <PlacesNamePlace class="full" :lat="u.lat" :lon="u.lon" @saved="emit('changed')" />
        <UiButton type="button" variant="link" size="sm" class="pl-toggle full" :aria-expanded="openRow === `u${u.lat},${u.lon}`" @click="openRow = openRow === `u${u.lat},${u.lon}` ? null : `u${u.lat},${u.lon}`">Visits</UiButton>
        <ul v-if="openRow === `u${u.lat},${u.lon}`" class="pl-visits">
          <li v-for="v in visitsOfSpot(u)" :key="v.id"><span>{{ when(v) }}</span><small>{{ fmtMinutes(v.minutes) }}</small><IconButton label="Hide this visit" icon="EyeOff" variant="ghost" class="pl-hide" @click="hide(v)" /></li>
        </ul>
      </li>
    </ul>
    <p v-if="unnamed.length > SHOWN" class="m-0 text-[13px] text-muted-foreground more">{{ unnamed.length - SHOWN }} more unnamed places; name the ones above first.</p>
  </div>
</template>

<style scoped>
.pl { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.pl-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; padding: 9px 0; border-bottom: 1px solid var(--line); }
.pl-row:last-child { border-bottom: 0; }
.pl-row.pl-open { background: var(--panel2); margin: 0 -8px; padding-left: 8px; padding-right: 8px; border-radius: 6px; }
.l { display: flex; flex-direction: column; min-width: 0; }
.n { font-weight: 500; overflow-wrap: anywhere; display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.un .n { color: var(--text-muted); font-style: italic; font-weight: 400; }
.s { color: var(--text-muted); font-size: 12px; }
.r { display: flex; flex-direction: column; align-items: flex-end; font-size: 12.5px; white-space: nowrap; }
.r small { color: var(--text-muted); font-size: 11.5px; }
.home { justify-self: start; }
.pl-acts { grid-column: 1 / -1; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.pl-toggle { padding: 0; height: auto; color: var(--text-muted); font-size: 12.5px; justify-self: start; }
.pl-visits { grid-column: 1 / -1; list-style: none; margin: 0; padding: 0 0 0 10px; border-left: 2px solid var(--line); display: flex; flex-direction: column; }
.pl-visits li { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 8px; align-items: center; font-size: 12.5px; }
.pl-visits small { color: var(--text-muted); }
.pl-visits :deep(.pl-hide) { width: 28px; height: 28px; }
.full { grid-column: 1 / -1; }
.more { margin: 8px 0 0; }
@media (max-width: 859.98px) {
  .home { min-height: 44px; }
  .pl-visits :deep(.pl-hide) { width: 44px; height: 44px; }
}
</style>
