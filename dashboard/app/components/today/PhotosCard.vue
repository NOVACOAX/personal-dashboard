<script setup lang="ts">
import type { DayView } from '~~/shared/types/insights'

const props = defineProps<{ day: DayView | null; failed: boolean; people: { id: string; name: string; personId?: number | null }[] | null; peopleFailed: boolean }>()

const SHOWN = 12
// Time order: clusters by start, then the photos with no place (their times are not in the cluster list).
const ids = computed(() => {
  const d = props.day
  if (!d) return []
  const clusters = [...d.photos.clusters].sort((a, b) => a.start.localeCompare(b.start))
  return [...new Set([...clusters.flatMap(c => c.photoIds), ...d.photos.unplaced])]
})
const shown = computed(() => ids.value.slice(0, SHOWN))

// People counted across clusters; only the ones Immich has named.
const faces = computed(() => {
  const names = new Map((props.people ?? []).map(p => [p.id, p.name]))
  const profiles = new Map((props.people ?? []).map(p => [p.id, p.personId ?? null]))
  const counts = new Map<string, number>()
  for (const c of props.day?.photos.clusters ?? []) for (const p of c.people) counts.set(p.id, (counts.get(p.id) ?? 0) + p.count)
  return [...counts.entries()]
    .flatMap(([id, count]) => (names.has(id) ? [{ id, name: names.get(id)!, count, personId: profiles.get(id) ?? null }] : []))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 8)
})
const more = computed(() => (props.day ? `${ids.value.length} ${ids.value.length === 1 ? 'photo' : 'photos'}` : undefined))
</script>

<template>
  <Card title="Photos" color="var(--c-photo)" :more="more">
    <LoadState :ready="!!day" :failed="failed" what="photos">
      <EmptyState v-if="!ids.length" title="No photos on this day" text="Photos appear once Immich has synced them." />
      <template v-else>
        <div class="photos">
          <div v-for="(id, i) in shown" :key="id" class="ph"><MediaPhotoTile :ids="ids" :index="i" :videos="day?.photos.videos" /></div>
        </div>
        <p v-if="ids.length > shown.length" class="m-0 text-[13px] text-muted-foreground rest">+{{ ids.length - shown.length }} more</p>
        <template v-if="faces.length">
          <h3 class="sub-h">People in these photos</h3>
          <div class="faces"><FaceChip v-for="f in faces" :key="f.id" :src="`/api/people/${encodeURIComponent(f.id)}/thumbnail`" :name="f.name" :count="f.count" :to="f.personId ? `/people/${f.personId}` : undefined" /></div>
        </template>
        <p v-else-if="peopleFailed" class="m-0 text-[13px] text-muted-foreground rest">Names of people couldn't load.</p>
      </template>
    </LoadState>
  </Card>
</template>

<style scoped>
.photos { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
.ph { aspect-ratio: 1; min-width: 0; }
.rest { margin: 0; }
.sub-h { margin: 0; font-size: 13.5px; font-weight: 500; color: var(--text-muted); }
/* phone: one horizontal strip */
@media (max-width: 859.98px) {
  .photos { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 4px; }
  .ph { width: 76px; flex: none; }
}
</style>
