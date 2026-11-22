<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
// A "show more" block in Settings (shadcn Collapsible): set-up steps and the like, closed by default.
const props = defineProps<{ label: string; defaultOpen?: boolean }>()
const open = ref(props.defaultOpen ?? false)
</script>

<template>
  <UiCollapsible v-model:open="open" class="st-more">
    <UiCollapsibleTrigger class="st-more-trigger">
      <ChevronRight :size="15" aria-hidden="true" :class="['st-more-chev', open && 'st-more-chev-open']" />{{ label }}
    </UiCollapsibleTrigger>
    <UiCollapsibleContent class="st-more-body">
      <slot />
    </UiCollapsibleContent>
  </UiCollapsible>
</template>
