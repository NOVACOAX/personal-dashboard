<script setup lang="ts">
import type { MusicSource } from '~~/shared/types/music'

// "Where you listen": each source's share of listening time, in the sources' own colours.
const props = defineProps<{ bySource: Record<MusicSource, number> }>()
const items = computed(() => (Object.keys(props.bySource) as MusicSource[])
  .map(s => ({ name: MUSIC_LABELS[s], seconds: props.bySource[s] * 60 }))
  .sort((a, b) => b.seconds - a.seconds))
const slots = Object.fromEntries((Object.keys(MUSIC_SLOTS) as MusicSource[]).map(s => [MUSIC_LABELS[s], MUSIC_SLOTS[s]]))
</script>

<template>
  <CodingDonut :items="items" :slots="slots" :height="180" />
</template>
