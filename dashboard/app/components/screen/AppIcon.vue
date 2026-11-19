<script setup lang="ts">
// An app icon or favicon; a missing or broken image shows the first letter on --panel2.
withDefaults(defineProps<{ src: string | null; name: string; size?: number }>(), { size: 26 })
</script>

<template>
  <span class="ai" :style="{ width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.45)}px` }">
    <ImgTile :src="src" :letter="name" />
  </span>
</template>

<style scoped>
.ai { display: inline-block; flex: none; }
.ai :deep(.imgtile) { border-radius: 22%; }
</style>
