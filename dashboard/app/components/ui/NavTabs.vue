<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'

// Page switches that are links (Coding ↔ Insights, Timeline's Day/Week/Month) styled as shadcn Tabs.
defineProps<{ tabs: { id: string; label: string; to: RouteLocationRaw }[]; current: string; ariaLabel: string }>()
</script>

<template>
  <UiTabs :model-value="current" activation-mode="manual">
    <UiTabsList class="nav-tabs h-auto border bg-card p-[3px]" :aria-label="ariaLabel">
      <UiTabsTrigger
        v-for="t in tabs" :key="t.id" :value="t.id" as-child
        class="h-9 rounded-md border-0 px-3 font-normal text-muted-foreground data-[state=active]:bg-accent data-[state=active]:font-medium data-[state=active]:text-foreground data-[state=active]:shadow-none dark:data-[state=active]:bg-accent"
      >
        <NuxtLink :to="t.to" :aria-current="t.id === current ? 'page' : undefined">{{ t.label }}</NuxtLink>
      </UiTabsTrigger>
    </UiTabsList>
  </UiTabs>
</template>

<style>
@media (max-width: 859.98px) {
  .nav-tabs [data-slot='tabs-trigger'] { min-height: 44px; }
}
</style>
