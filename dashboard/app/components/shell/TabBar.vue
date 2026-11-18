<script setup lang="ts">
defineProps<{ moreOpen: boolean }>()
defineEmits<{ more: [] }>()
const route = useRoute()
const tabs = NAV.filter(n => TAB_PATHS.includes(n.to))
// "More" reads as active when the current page is not one of the four tabs.
const onMore = computed(() => !tabs.some(t => isActive(t.to, route.path)))
</script>

<template>
  <nav class="tabbar" aria-label="Main">
    <NuxtLink v-for="t in tabs" :key="t.to" :to="t.to" :class="{ on: isActive(t.to, route.path) }" :aria-current="isActive(t.to, route.path) ? 'page' : undefined">
      <ShellNavIcon :name="t.icon" :size="20" />{{ t.label }}
    </NuxtLink>
    <button :class="{ on: onMore || moreOpen }" :aria-expanded="moreOpen" aria-haspopup="dialog" @click="$emit('more')">
      <ShellNavIcon name="Ellipsis" :size="20" />More
    </button>
  </nav>
</template>

<style scoped>
.tabbar button.on { color: var(--text); }
</style>
