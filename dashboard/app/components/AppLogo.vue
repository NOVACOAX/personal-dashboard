<script setup lang="ts">
withDefaults(defineProps<{ size?: number }>(), { size: 28 })
</script>

<template>
  <img src="/icon.svg" :width="size" :height="size" alt="" class="logo">
</template>

<style scoped>
.logo { display: block; border-radius: 22%; }
</style>
