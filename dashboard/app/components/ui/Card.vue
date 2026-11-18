<script setup lang="ts">
// Dashboard card: heading (optional source dot), optional right-hand text or link, then the body slot.
// `warn` is a line under the heading for a source whose sync is failing (Today passes it through each card).
defineProps<{ title: string; color?: string; more?: string; to?: string; sub?: string; warn?: string | null }>()
</script>

<template>
  <section class="card" :aria-label="title">
    <div class="card-h">
      <h2><i v-if="color" class="dot" :style="{ background: color }" aria-hidden="true" />{{ title }}</h2>
      <NuxtLink v-if="more && to" class="more" :to="to">{{ more }}</NuxtLink>
      <span v-else-if="more" class="more">{{ more }}</span>
    </div>
    <div v-if="sub" class="card-sub">{{ sub }}</div>
    <p v-if="warn" class="card-warn" role="status">{{ warn }}</p>
    <slot />
  </section>
</template>

<style scoped>
.card-warn { margin: 0; font-size: 12px; color: var(--bad); display: flex; align-items: center; gap: 6px; }
.card-warn::before { content: '!'; display: inline-grid; place-items: center; width: 14px; height: 14px; border-radius: 50%; border: 1.5px solid currentColor; font-size: 10px; font-weight: 600; flex: none; }
</style>
