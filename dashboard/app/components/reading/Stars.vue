<script setup lang="ts">
// Five stars; with `editable`, clicking one sets the rating and clicking the current one clears it.
const props = defineProps<{ value: number | null; editable?: boolean; size?: number }>()
const emit = defineEmits<{ change: [rating: number | null] }>()
const hover = ref<number | null>(null)
const shown = computed(() => hover.value ?? props.value ?? 0)
</script>

<template>
  <span v-if="!editable" class="stars" :style="{ fontSize: `${size ?? 13}px` }" :aria-label="value ? `${value} of 5 stars` : 'Not rated'">
    <span v-for="i in 5" :key="i" :class="{ on: i <= (value ?? 0) }" aria-hidden="true">★</span>
  </span>
  <span v-else class="stars rating" role="radiogroup" aria-label="Your rating" :style="{ fontSize: `${size ?? 22}px` }" @mouseleave="hover = null">
    <button
      v-for="i in 5" :key="i" type="button" role="radio" :aria-checked="value === i" :aria-label="`${i} ${i === 1 ? 'star' : 'stars'}`"
      :class="{ on: i <= shown }" @mouseenter="hover = i" @click="emit('change', value === i ? null : i)"
    >★</button>
  </span>
</template>

<style scoped>
.stars { color: var(--line2); letter-spacing: 1px; white-space: nowrap; }
.stars .on { color: var(--c-read); }
.rating button { font: inherit; background: none; border: 0; padding: 0 2px; color: var(--line2); cursor: pointer; min-height: 0; line-height: 1; }
.rating button.on { color: var(--c-read); }
</style>
