<script setup lang="ts">
// Photos together (people redesign §2): one place at a time ("Everywhere" or a top-10 place chip), combined with the
// month or year picked on the strip; newest first, 60 a page with Show more. A photo opens the viewer on what's loaded.
type Filter = { month?: string; year?: number }
const props = defineProps<{ personId: number; total: number; places: { key: string; place: string; photos: number }[]; filter: Filter }>()
const PAGE = 60

const place = ref('')
const ids = ref<string[]>([])
const count = ref(props.total)
const busy = ref(false)
const failed = ref(false)
const chips = computed(() => props.places.slice(0, 10))
let asked = 0

async function load(reset: boolean) {
  const ask = ++asked
  busy.value = true
  failed.value = false
  try {
    const query = { ...props.filter, ...(place.value ? { place: place.value } : {}), offset: reset ? 0 : ids.value.length, limit: PAGE }
    const r = await $fetch<{ ids: string[]; total: number }>(`/api/persons/${props.personId}/photos`, { query })
    if (ask !== asked) return
    ids.value = reset ? r.ids : [...ids.value, ...r.ids]
    count.value = r.total
  } catch {
    if (ask === asked) failed.value = true
  } finally {
    if (ask === asked) busy.value = false
  }
}
watch([() => props.personId, () => props.filter.month, () => props.filter.year, place], () => load(true), { immediate: true })
const more = computed(() => ids.value.length < count.value)
const filtered = computed(() => !!(place.value || props.filter.month || props.filter.year))
</script>

<template>
  <Card title="Photos" :more="count.toLocaleString('en-GB')">
    <div v-if="chips.length > 1" class="chips" role="group" aria-label="Where">
      <button type="button" class="chip" :aria-pressed="!place" @click="place = ''">Everywhere</button>
      <button v-for="p in chips" :key="p.key" type="button" class="chip" :aria-pressed="place === p.key" @click="place = place === p.key ? '' : p.key">
        {{ p.place }} <span>{{ p.photos.toLocaleString('en-GB') }}</span>
      </button>
    </div>
    <p v-if="failed" class="m-0 text-[13px] text-destructive" role="alert">
      Couldn't load the photos. <button type="button" class="retry" @click="load(!ids.length)">Try again</button>
    </p>
    <p v-else-if="!busy && !ids.length" class="m-0 text-[13px] text-muted-foreground">
      {{ filtered ? 'No photos together for this filter.' : 'No photos together yet.' }}
    </p>
    <div v-if="ids.length" class="pgrid" :aria-busy="busy">
      <div v-for="(pid, i) in ids" :key="pid" class="tile"><MediaPhotoTile :ids="ids" :index="i" /></div>
    </div>
    <div v-else-if="busy" class="pgrid" aria-hidden="true"><div v-for="i in 10" :key="i" class="tile ghost" /></div>
    <UiButton v-if="more && ids.length" type="button" variant="outline" size="sm" class="self-center" :disabled="busy" @click="load(false)">
      {{ busy ? 'Loading…' : 'Show more' }}
    </UiButton>
  </Card>
</template>

<style scoped>
.chips { display: flex; gap: 6px; flex-wrap: wrap; }
.chip { border: 1px solid var(--line); background: var(--panel); color: var(--text); border-radius: 999px; padding: 4px 11px; font: inherit; font-size: 13px; cursor: pointer; min-height: 30px; }
.chip span { color: var(--text-muted); margin-left: 2px; font-variant-numeric: tabular-nums; }
.chip[aria-pressed='true'] { background: var(--text); color: var(--panel); border-color: var(--text); }
.chip[aria-pressed='true'] span { color: inherit; opacity: 0.7; }
.chip:focus-visible { outline: 2px solid var(--c-photo); outline-offset: 2px; }
.pgrid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); grid-auto-rows: max-content; gap: 4px; }
.tile { aspect-ratio: 1; min-width: 0; border-radius: 6px; overflow: hidden; background: var(--panel2); }
.tile :deep(.imgtile) { border: 0; border-radius: 0; }
.tile :deep(.imgtile img) { object-fit: cover; }
.ghost { animation: pulse 1.4s ease-in-out infinite; }
.retry { background: none; border: 0; padding: 0; color: inherit; font: inherit; text-decoration: underline; cursor: pointer; }
@keyframes pulse { 50% { opacity: 0.55; } }
@media (max-width: 859.98px) {
  .pgrid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .chip { min-height: 36px; }
}
@media (prefers-reduced-motion: reduce) { .ghost { animation: none; } }
</style>
