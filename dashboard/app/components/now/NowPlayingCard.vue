<script setup lang="ts">
import type { NowItem } from '~~/shared/types/now'

// A live card (Music's Now playing, Watching's Now watching). It stays when nothing plays (one quiet line),
// so the page doesn't jump each minute.
withDefaults(defineProps<{ items: NowItem[] | null; clock: number; title?: string; color?: string; empty?: string }>(), {
  title: 'Now playing', color: 'var(--c-music)', empty: 'Nothing playing right now',
})
</script>

<template>
  <Card :title="title" :color="color" sub="Live · not tied to the range">
    <UiSkeleton v-if="items === null" class="h-14 rounded-[10px] bg-muted-foreground/10" />
    <p v-else-if="!items.length" class="m-0 text-[13px] text-muted-foreground">{{ empty }}</p>
    <div v-else class="flex flex-col gap-4">
      <NowItem v-for="i in items" :key="`${i.source}-${i.title}-${i.device}`" :item="i" :clock="clock" :color="color" />
    </div>
  </Card>
</template>
