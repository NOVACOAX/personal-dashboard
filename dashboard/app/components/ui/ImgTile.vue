<script setup lang="ts">
// An image that keeps its box when the picture is missing or broken: a letter tile when a `letter` is given, else a plain tile.
// The parent sets the size; this fills it, so nothing jumps.
const props = defineProps<{ src: string | null; letter?: string; round?: boolean }>()
const broken = ref(false)
watch(() => props.src, () => { broken.value = false })
// A server-rendered <img> can fail before Vue attaches @error, so check it once after mount too.
const img = ref<HTMLImageElement | null>(null)
onMounted(() => { if (img.value?.complete && img.value.naturalWidth === 0) broken.value = true })
const initial = computed(() => (Array.from((props.letter ?? '').trim())[0] ?? '').toUpperCase())
</script>

<template>
  <span class="imgtile" :class="{ round }">
    <img v-if="src && !broken" ref="img" :src="src" alt="" loading="lazy" @error="broken = true">
    <b v-else-if="initial" aria-hidden="true">{{ initial }}</b>
  </span>
</template>

<style scoped>
.imgtile { display: grid; place-items: center; width: 100%; height: 100%; background: var(--panel2); border: 1px solid var(--line); border-radius: 6px; overflow: hidden; color: var(--text-muted); }
.imgtile.round { border-radius: 50%; }
.imgtile img { width: 100%; height: 100%; object-fit: cover; display: block; }
.imgtile b { font-size: 1.1em; font-weight: 600; }
</style>
