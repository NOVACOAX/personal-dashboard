<script setup lang="ts">
defineEmits<{ close: [] }>()
const route = useRoute()
// Everything the tab bar does not already show, Settings included.
const rest = NAV.filter(n => !TAB_PATHS.includes(n.to))
</script>

<template>
  <div class="sheet-back" @click="$emit('close')" />
  <div class="sheet" role="dialog" aria-modal="true" aria-label="More pages" @keydown.esc="$emit('close')">
    <div class="sheet-h">
      <span>More</span>
      <button class="side-toggle" aria-label="Close" @click="$emit('close')"><ShellNavIcon name="X" /></button>
    </div>
    <NuxtLink
      v-for="n in rest" :key="n.to" :to="n.to" :class="{ on: isActive(n.to, route.path) }"
      :aria-current="isActive(n.to, route.path) ? 'page' : undefined" @click="$emit('close')"
    >
      <span :style="n.color ? { color: n.color } : undefined" class="ico"><ShellNavIcon :name="n.icon" /></span>{{ n.label }}
    </NuxtLink>
    <div class="foot"><ShellFootButtons /></div>
  </div>
</template>

<style scoped>
.ico { display: inline-flex; }
</style>
