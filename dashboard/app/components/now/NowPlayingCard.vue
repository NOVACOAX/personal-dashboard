<script setup lang="ts">
import type { NowItem } from '~~/shared/types/now'

// Music's live card. It stays when nothing plays (one quiet line), so the page doesn't jump each minute.
defineProps<{ items: NowItem[] | null; clock: number }>()
</script>

<template>
  <Card title="Now playing" color="var(--c-music)" sub="Live · not tied to the range">
    <UiSkeleton v-if="items === null" class="h-14 rounded-[10px] bg-muted-foreground/10" />
    <p v-else-if="!items.length" class="m-0 text-[13px] text-muted-foreground">Nothing playing right now</p>
    <div v-else class="flex flex-col gap-4">
      <NowItem v-for="i in items" :key="`${i.source}-${i.title}-${i.device}`" :item="i" :clock="clock" color="var(--c-music)" />
    </div>
  </Card>
</template>
