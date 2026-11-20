<script setup lang="ts">
// A photo thumbnail that opens the full-page viewer on `ids[index]` (the set it belongs to). The parent sizes it.
const props = defineProps<{ ids: string[]; index: number; videoIds?: string[] }>()
const { open } = useMediaViewer()
const id = computed(() => props.ids[props.index]!)
</script>

<template>
  <!-- data-slot keeps the old global button look (a filled accent button) off this plain tile -->
  <button type="button" class="photo-tile" data-slot="photo-tile" :aria-label="`Open photo ${index + 1} of ${ids.length}`" @click="open(ids, index, { videoIds })">
    <ImgTile :src="`/api/photos/${encodeURIComponent(id)}/thumbnail`" />
  </button>
</template>

<style scoped>
.photo-tile { display: block; width: 100%; height: 100%; padding: 0; border: 0; background: none; border-radius: 6px; cursor: zoom-in; }
.photo-tile:hover { filter: brightness(1.06); }
.photo-tile:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
</style>
