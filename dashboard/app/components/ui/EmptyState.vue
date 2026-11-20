<script setup lang="ts">
// Dashed box (shadcn Card): what will appear and where it comes from; `stage2` adds the "Stage 2" tag.
defineProps<{ title: string; text?: string; stage2?: boolean }>()
</script>

<template>
  <UiCard class="gap-1.5 rounded-lg border-dashed border-input bg-transparent p-3.5 text-[13px] text-muted-foreground shadow-none">
    <strong class="text-sm font-medium text-foreground">{{ title }}</strong>
    <span v-if="text">{{ text }}</span>
    <span v-if="stage2" class="tag stage2">Stage 2</span>
  </UiCard>
</template>
