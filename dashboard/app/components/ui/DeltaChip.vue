<script setup lang="ts">
// Change against the previous equal period; colour follows "better/worse" (see delta() in utils/format).
defineProps<{ text: string; cls: 'up' | 'down' | 'flat' }>()
</script>

<template>
  <span class="delta" :class="cls">{{ text }}</span>
</template>
