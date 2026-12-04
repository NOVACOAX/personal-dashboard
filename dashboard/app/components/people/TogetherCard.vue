<script setup lang="ts">
import type { Profile } from '~/utils/people'

// Together (spec §10.2): photos with this person from the dashboard's own photo events: how many, first and last,
// the newest (opening the media viewer), and photos per year.
const props = defineProps<{ together: NonNullable<Profile['together']> }>()
const now = new Date()
const max = computed(() => Math.max(1, ...props.together.perYear.map(y => y.photos)))
const count = computed(() => `${props.together.photos.toLocaleString('en-GB')} photo${props.together.photos === 1 ? '' : 's'}`)
</script>

<template>
  <Card title="Together" :more="together.photos ? count : undefined">
    <p v-if="!together.photos" class="m-0 text-[13px] text-muted-foreground">No photos together yet.</p>
    <template v-else>
      <p class="when">First {{ dateLabel(together.first, now) }} · last {{ dateLabel(together.last, now) }}</p>
      <div class="strip">
        <PhotoTile v-for="(pid, i) in together.recent" :key="pid" :ids="together.recent" :index="i" class="tile" />
      </div>
      <div v-if="together.perYear.length > 1" class="years">
        <BarRow v-for="y in together.perYear" :key="y.year" :name="String(y.year)" :value="y.photos.toLocaleString('en-GB')" :pct="(y.photos / max) * 100" />
      </div>
    </template>
  </Card>
</template>

<style scoped>
.when { margin: 0; color: var(--soft); font-size: 13.5px; }
.strip { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 4px; }
.tile { aspect-ratio: 1; background: var(--panel2); border-radius: 6px; overflow: hidden; }
.years { display: flex; flex-direction: column; gap: 8px; }
@media (max-width: 859.98px) {
  .strip { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}
</style>
