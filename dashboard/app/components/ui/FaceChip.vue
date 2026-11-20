<script setup lang="ts">
// Person chip: face crop, name and optional photo count. A missing or broken image falls back to a letter tile.
const props = defineProps<{ src: string | null; name: string; count?: number }>()
const broken = ref(false)
watch(() => props.src, () => { broken.value = false })
// A server-rendered <img> can fail before Vue attaches @error, so check it once after mount too.
const img = ref<HTMLImageElement | null>(null)
onMounted(() => { if (img.value?.complete && img.value.naturalWidth === 0) broken.value = true })
const letter = computed(() => (Array.from(props.name.trim())[0] ?? '?').toUpperCase())
</script>

<template>
  <span class="face">
    <img v-if="src && !broken" ref="img" :src="src" alt="" class="crop" loading="lazy" @error="broken = true">
    <b v-else class="letter" aria-hidden="true">{{ letter }}</b>
    {{ name }}<span v-if="count !== undefined" class="count">{{ count }}</span>
  </span>
</template>

<style scoped>
.crop { width: 24px; height: 24px; border-radius: 50%; object-fit: cover; flex: none; }
.letter { background: var(--c-screen); }
.count { color: var(--text-muted); }
</style>
