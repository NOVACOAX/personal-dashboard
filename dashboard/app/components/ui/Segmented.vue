<script setup lang="ts">
import { cn } from '@/lib/utils'

// A segmented control (range, source, sort…) on shadcn's ToggleGroup: one option is always on. An option can carry
// a count, a "Stage 2" tag, or be disabled with a reason (its title).
type SegmentedOption = { id: string; label: string; n?: number; disabled?: boolean; title?: string; tag?: string }
const props = defineProps<{ modelValue: string | null; options: readonly SegmentedOption[]; ariaLabel: string; small?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [id: string] }>()
// A single toggle group lets the on item be clicked off; here clicking it again changes nothing.
const pick = (v: unknown) => { if (typeof v === 'string' && v && v !== props.modelValue) emit('update:modelValue', v) }
</script>

<template>
  <UiToggleGroup
    type="single" :model-value="modelValue ?? ''" :spacing="1" :aria-label="ariaLabel"
    :class="cn('seg-ctl max-w-full flex-wrap gap-0.5 rounded-lg border bg-card p-[3px]', small && 'seg-ctl-small')"
    @update:model-value="pick"
  >
    <UiToggleGroupItem
      v-for="o in options" :key="o.id" :value="o.id" :disabled="o.disabled" :title="o.title"
      :class="cn('h-9 rounded-md px-3 font-normal text-muted-foreground shadow-none hover:bg-accent hover:text-foreground data-[state=on]:bg-accent data-[state=on]:font-medium data-[state=on]:text-foreground', small && 'h-8 px-2.5 text-[13px]')"
    >
      {{ o.label }}<span v-if="o.n !== undefined" class="text-xs text-muted-foreground tabular-nums">{{ o.n }}</span><span v-if="o.tag" class="tag stage2">{{ o.tag }}</span>
    </UiToggleGroupItem>
  </UiToggleGroup>
</template>

<style>
/* phones: 44px touch targets (unscoped so it reaches the items, which are another component's roots) */
@media (max-width: 859.98px) {
  .seg-ctl [data-slot='toggle-group-item'] { min-height: 44px; }
}
</style>
