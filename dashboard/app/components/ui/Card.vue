<script setup lang="ts">
// Dashboard card: heading (optional source dot), optional right-hand text or link, then the body slot.
defineProps<{ title: string; color?: string; more?: string; to?: string; sub?: string }>()
</script>

<template>
  <section class="card" :aria-label="title">
    <div class="card-h">
      <h2><i v-if="color" class="dot" :style="{ background: color }" aria-hidden="true" />{{ title }}</h2>
      <NuxtLink v-if="more && to" class="more" :to="to">{{ more }}</NuxtLink>
      <span v-else-if="more" class="more">{{ more }}</span>
    </div>
    <div v-if="sub" class="card-sub">{{ sub }}</div>
    <slot />
  </section>
</template>
