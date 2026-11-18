<script setup lang="ts">
// Body of a card that depends on one API call: an error line when the call failed (never zeros),
// a quiet "Loading" until the data is there, then the slot.
defineProps<{ ready: boolean; failed: boolean; what: string }>()
</script>

<template>
  <p v-if="failed" class="card-err" role="alert">Couldn't load {{ what }}. Try refreshing the page.</p>
  <p v-else-if="!ready" class="card-wait">Loading…</p>
  <slot v-else />
</template>
