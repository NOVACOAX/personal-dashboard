<script setup lang="ts">
// Dashboard card on shadcn's Card: heading (optional source dot), optional right-hand text or link, then the body.
// `warn` is a line under the heading for a source whose sync is failing (Today passes it through each card).
defineProps<{ title: string; color?: string; more?: string; to?: string; sub?: string; warn?: string | null }>()
</script>

<template>
  <UiCard role="region" :aria-label="title" class="min-w-0 gap-3.5 rounded-[10px] p-(--pad) shadow-none">
    <UiCardHeader class="flex items-center justify-between gap-2 px-0">
      <UiCardTitle role="heading" aria-level="2" class="flex min-w-0 items-center gap-2 text-[14.5px] leading-snug">
        <i v-if="color" class="size-2 shrink-0 rounded-full" :style="{ background: color }" aria-hidden="true" />{{ title }}
      </UiCardTitle>
      <slot v-if="$slots.more" name="more" />
      <NuxtLink v-else-if="more && to" class="shrink-0 text-[13px] text-muted-foreground no-underline hover:text-foreground hover:underline" :to="to">{{ more }}</NuxtLink>
      <span v-else-if="more" class="shrink-0 text-[13px] text-muted-foreground">{{ more }}</span>
    </UiCardHeader>
    <UiCardDescription v-if="sub" class="-mt-2 text-[13px]">{{ sub }}</UiCardDescription>
    <p v-if="warn" class="card-warn" role="status">{{ warn }}</p>
    <slot />
  </UiCard>
</template>

<style scoped>
.card-warn { margin: 0; font-size: 13px; color: var(--bad); display: flex; align-items: center; gap: 6px; }
.card-warn::before { content: '!'; display: inline-grid; place-items: center; width: 14px; height: 14px; border-radius: 50%; border: 1.5px solid currentColor; font-size: 10px; font-weight: 600; flex: none; }
</style>
