<script setup lang="ts">
// A Settings card that isn't a source: a heading, an optional line under it, then its controls.
defineProps<{ id: string; title: string; sub?: string }>()
</script>

<template>
  <UiCard :id="id" class="scroll-mt-24 gap-4 rounded-[10px] p-(--pad) shadow-none">
    <div>
      <h3 class="pn-title">{{ title }}</h3>
      <p v-if="sub" class="pn-sub">{{ sub }}</p>
    </div>
    <slot />
  </UiCard>
</template>

<style scoped>
.pn-title { margin: 0; font-size: 15px; font-weight: 600; line-height: 1.3; }
.pn-sub { margin: 2px 0 0; font-size: 13px; color: var(--text-muted); }
</style>
