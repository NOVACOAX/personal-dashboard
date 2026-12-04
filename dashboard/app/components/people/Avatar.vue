<script setup lang="ts">
// A person's face (picked photo, Immich crop or contact photo, via /api/persons/:id/face), or their initials.
const props = withDefaults(defineProps<{ src: string | null; name: string; size?: number }>(), { size: 40 })
const broken = ref(false)
watch(() => props.src, () => { broken.value = false })
const img = ref<HTMLImageElement | null>(null)
onMounted(() => { if (img.value?.complete && img.value.naturalWidth === 0) broken.value = true })
</script>

<template>
  <span class="av" :style="{ width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.38)}px` }">
    <img v-if="src && !broken" ref="img" :src="src" alt="" loading="lazy" @error="broken = true">
    <b v-else aria-hidden="true">{{ initialsOf(name) }}</b>
  </span>
</template>

<style scoped>
.av { flex: none; display: inline-grid; place-items: center; border-radius: 50%; overflow: hidden; background: color-mix(in oklab, var(--c-screen) 35%, var(--bg)); color: var(--text); }
.av img { width: 100%; height: 100%; object-fit: cover; }
.av b { font-weight: 600; letter-spacing: 0.02em; }
</style>
