<script setup lang="ts">
import { cn } from '@/lib/utils'

// Change against the previous equal period on shadcn's Badge; colour follows "better/worse" (delta() in utils/format).
const props = defineProps<{ text: string; cls: 'up' | 'down' | 'flat' }>()
const tone = computed(() => ({ up: 'bg-good/15 text-good', down: 'bg-bad/15 text-bad', flat: 'bg-muted text-muted-foreground' })[props.cls])
</script>

<template>
  <UiBadge variant="secondary" :class="cn('rounded-[5px] px-1.5 py-0 align-baseline text-xs font-medium', tone)">{{ text }}</UiBadge>
</template>
