<script setup lang="ts">
// Dashed box: what will appear and where it comes from; `stage2` adds the "Stage 2" tag.
defineProps<{ title: string; text?: string; stage2?: boolean }>()
</script>

<template>
  <div class="empty">
    <strong>{{ title }}</strong>
    <span v-if="text">{{ text }}</span>
    <span v-if="stage2" class="tag stage2">Stage 2</span>
  </div>
</template>
