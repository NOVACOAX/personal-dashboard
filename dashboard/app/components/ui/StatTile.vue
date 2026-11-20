<script setup lang="ts">
// A number with its label on shadcn's Card. The label always accompanies the optional source colour dot,
// so colour is never the only cue.
defineProps<{
  label: string
  value: string
  delta?: { text: string; cls: 'up' | 'down' | 'flat' }
  note?: string
  color?: string
}>()
</script>

<template>
  <UiCard class="relative min-w-0 gap-1 rounded-[10px] p-(--pad-tile) shadow-none">
    <div class="flex items-center gap-1.5 text-[13px] text-muted-foreground"><i v-if="color" class="inline-block size-2 shrink-0 rounded-[2px]" :style="{ background: color }" aria-hidden="true" />{{ label }}</div>
    <div class="text-2xl font-semibold tracking-tight">{{ value }}</div>
    <div v-if="delta || note" class="text-[13px] text-muted-foreground"><DeltaChip v-if="delta" :text="delta.text" :cls="delta.cls" /> {{ note }}</div>
  </UiCard>
</template>
