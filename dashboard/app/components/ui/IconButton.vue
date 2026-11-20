<script setup lang="ts">
// An icon-only button (shadcn Button, size icon) whose label shows as a tooltip and is its accessible name.
// 44px square on phones. `icon` is a lucide name as ShellNavIcon takes it.
// The tooltip is the root (no element of its own), so class, @click and aria-* go to the button itself.
defineOptions({ inheritAttrs: false })
withDefaults(defineProps<{ label: string; icon: string; variant?: 'outline' | 'ghost'; disabled?: boolean }>(), { variant: 'outline' })
</script>

<template>
  <UiTooltip>
    <UiTooltipTrigger as-child>
      <UiButton v-bind="$attrs" type="button" :variant="variant" size="icon" class="icon-btn" :aria-label="label" :disabled="disabled">
        <ShellNavIcon :name="icon" :size="16" />
      </UiButton>
    </UiTooltipTrigger>
    <UiTooltipContent>{{ label }}</UiTooltipContent>
  </UiTooltip>
</template>

<style>
@media (max-width: 859.98px) {
  .icon-btn { width: 44px; height: 44px; }
}
</style>
