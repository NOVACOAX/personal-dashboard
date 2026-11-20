<script setup lang="ts">
// Body of a card that depends on one API call: an error line when the call failed (never zeros),
// skeleton lines until the data is there, then the slot.
defineProps<{ ready: boolean; failed: boolean; what: string }>()
</script>

<template>
  <p v-if="failed" class="m-0 text-[13px] text-destructive" role="alert">Couldn't load {{ what }}. Try refreshing the page.</p>
  <div v-else-if="!ready" class="flex flex-col gap-2 py-1" role="status" :aria-label="`Loading ${what}`">
    <UiSkeleton class="h-4 w-3/4 bg-muted-foreground/15" />
    <UiSkeleton class="h-4 w-1/2 bg-muted-foreground/15" />
  </div>
  <slot v-else />
</template>
