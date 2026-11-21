<script setup lang="ts">
import type { PlaylistCard } from '~~/shared/types/music'
import { useMediaQuery } from '@vueuse/core'
import { playlistFold } from '~/utils/music'

// Spotify playlists; each opens in Spotify in a new tab (a plain link, nothing is sent from here).
// One row at first (6 across, 3 on mid widths, two rows of 2 on phones), then "Show all" opens the rest in place.
const props = defineProps<{ playlists: PlaylistCard[]; phrase: string }>()
const mid = useMediaQuery('(max-width: 1100px)')
const phone = useMediaQuery('(max-width: 859.98px)')
const fold = computed(() => playlistFold(props.playlists.length, phone.value ? 'phone' : mid.value ? 'mid' : 'wide'))
const open = ref(false)
const shown = computed(() => (open.value ? props.playlists : props.playlists.slice(0, fold.value.shown)))
const toggle = ref<{ $el: HTMLElement } | null>(null)
async function flip() {
  open.value = !open.value
  // Closing shrinks the grid above the button; keep the button where the user is looking.
  if (!open.value) {
    await nextTick()
    toggle.value?.$el.scrollIntoView({ block: 'nearest' })
  }
}
</script>

<template>
  <p v-if="!playlists.length" class="m-0 text-[13px] text-muted-foreground">No playlists yet. They arrive with Spotify's daily library snapshot.</p>
  <div v-else class="pl-grid">
    <a v-for="p in shown" :key="p.id" class="pl" :href="p.url" target="_blank" rel="noopener">
      <span class="cv"><ImgTile :src="p.image" :letter="p.name" /></span>
      <b>{{ p.name }}</b>
      <small>{{ p.tracks === null ? '' : `${p.tracks.toLocaleString('en')} songs · ` }}{{ p.playsInRange ? `played ${p.playsInRange} ${p.playsInRange === 1 ? 'time' : 'times'} ${phrase}` : `not played ${phrase}` }}</small>
      <small class="open">Open in Spotify ↗</small>
    </a>
  </div>
  <UiButton v-if="fold.hidden > 0" ref="toggle" variant="outline" size="sm" class="self-start" :aria-expanded="open" @click="flip">
    {{ open ? 'Show fewer' : `Show all ${playlists.length} playlists` }}
  </UiButton>
</template>

<style scoped>
.pl-grid { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 12px; }
.pl { display: flex; flex-direction: column; gap: 4px; min-width: 0; color: inherit; text-decoration: none; }
.pl .cv { width: 100%; aspect-ratio: 1; display: block; }
.pl .cv :deep(.imgtile) { border-radius: 8px; }
.pl b { font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pl small { color: var(--text-muted); font-size: 12px; }
.pl .open { color: var(--c-music); }
.pl:hover b { text-decoration: underline; }
@media (max-width: 1100px) { .pl-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (max-width: 859.98px) { .pl-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
