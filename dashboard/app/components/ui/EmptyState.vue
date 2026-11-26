<script setup lang="ts">
// Dashed box (shadcn Card): what will appear and where it comes from.
defineProps<{ title: string; text?: string }>()
</script>

<template>
  <UiCard class="gap-1.5 rounded-lg border-dashed border-input bg-transparent p-3.5 text-[13px] text-muted-foreground shadow-none">
    <strong class="text-sm font-medium text-foreground">{{ title }}</strong>
    <span v-if="text">{{ text }}</span>
  </UiCard>
</template>
