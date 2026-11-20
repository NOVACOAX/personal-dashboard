<script setup lang="ts">
import type { ContinueItem } from '~~/shared/types/watching'

// Posters to pick up again, each opening the item in Jellyfin's web app where it was left.
const props = defineProps<{ items: ContinueItem[]; jellyfin: string | null }>()
const href = (id: string) => (props.jellyfin ? `${props.jellyfin}/web/#/details?id=${encodeURIComponent(id)}` : null)
</script>

<template>
  <p v-if="!items.length" class="m-0 text-[13px] text-muted-foreground">Nothing half-watched in the last 30 days.</p>
  <div v-else class="posters">
    <component
      :is="href(p.itemId) ? 'a' : 'div'" v-for="p in items" :key="p.itemId" class="poster"
      v-bind="href(p.itemId) ? { href: href(p.itemId), target: '_blank', rel: 'noopener noreferrer' } : {}"
    >
      <span class="img">
        <ImgTile :src="p.image" :letter="p.title" />
        <span class="play" aria-hidden="true">▶</span>
        <span v-if="p.progress > 0" class="prog"><i :style="{ width: `${Math.round(p.progress * 100)}%` }" /></span>
      </span>
      <b>{{ p.title }}</b>
      <small>{{ p.sub }}</small>
      <small v-if="href(p.itemId)" class="open">Open in Jellyfin ↗</small>
    </component>
  </div>
</template>

<style scoped>
.posters { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 12px; }
.poster { display: flex; flex-direction: column; gap: 4px; min-width: 0; color: inherit; text-decoration: none; }
.img { position: relative; display: block; aspect-ratio: 2 / 3; }
.img :deep(.imgtile) { border-radius: 8px; }
.play { position: absolute; inset: 0; display: grid; place-items: center; color: #fff; font-size: 22px; opacity: 0; transition: opacity 0.15s; background: rgb(0 0 0 / 30%); border-radius: 8px; }
.poster:hover .play, .poster:focus-visible .play { opacity: 1; }
.prog { position: absolute; left: 6px; right: 6px; bottom: 6px; height: 4px; background: rgb(0 0 0 / 45%); border-radius: 2px; overflow: hidden; }
.prog i { display: block; height: 100%; background: var(--c-watch); }
b { font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
small { color: var(--text-muted); font-size: 12px; }
.open { color: var(--c-watch); }
@media (max-width: 1100px) { .posters { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
</style>
