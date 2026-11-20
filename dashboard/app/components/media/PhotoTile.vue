<script setup lang="ts">
import { Play } from 'lucide-vue-next'
import { fmtDuration } from '~/utils/viewer'

// A photo or video thumbnail that opens the full-page viewer on `ids[index]` (the set it belongs to). `videos`
// marks the set's videos with their length (seconds; 0 = unknown): those get a play badge. The parent sizes it.
const props = defineProps<{ ids: string[]; index: number; videos?: Record<string, number> }>()
const { open } = useMediaViewer()
const id = computed(() => props.ids[props.index]!)
const length = computed(() => props.videos?.[id.value])
const isVideo = computed(() => length.value !== undefined)
</script>

<template>
  <!-- data-slot keeps the old global button look (a filled accent button) off this plain tile -->
  <button
    type="button" class="photo-tile" data-slot="photo-tile"
    :aria-label="`Open ${isVideo ? 'video' : 'photo'} ${index + 1} of ${ids.length}${isVideo && length ? `, ${fmtDuration(length)}` : ''}`"
    @click="open(ids, index, { videos })"
  >
    <ImgTile :src="`/api/photos/${encodeURIComponent(id)}/thumbnail`" />
    <span v-if="isVideo" class="video-badge" aria-hidden="true"><Play :size="10" fill="currentColor" />{{ length ? fmtDuration(length) : '' }}</span>
  </button>
</template>

<style scoped>
.photo-tile { position: relative; display: block; width: 100%; height: 100%; padding: 0; border: 0; background: none; border-radius: 6px; cursor: zoom-in; }
.photo-tile:hover { filter: brightness(1.06); }
.photo-tile:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
</style>

<style>
/* shared with the viewer's film strip */
.video-badge { position: absolute; right: 4px; bottom: 4px; display: inline-flex; align-items: center; gap: 3px; padding: 1px 5px; border-radius: 4px; background: rgb(0 0 0 / 65%); color: #fff; font-size: 11px; font-weight: 500; line-height: 16px; font-variant-numeric: tabular-nums; pointer-events: none; }
</style>
