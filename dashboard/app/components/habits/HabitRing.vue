<script setup lang="ts">
// Today's progress ring in the habit's colour, its icon in the middle.
const props = withDefaults(defineProps<{ fill: number; color: string; icon: string; size?: number; stroke?: number }>(), { size: 46, stroke: 4.5 })
const r = computed(() => (props.size - props.stroke) / 2)
const c = computed(() => 2 * Math.PI * r.value)
</script>

<template>
  <span class="habit-ring" :style="{ width: `${size}px`, height: `${size}px`, color }" aria-hidden="true">
    <svg class="ring-track" :width="size" :height="size" :viewBox="`0 0 ${size} ${size}`">
      <circle :cx="size / 2" :cy="size / 2" :r="r" fill="none" stroke="currentColor" stroke-opacity="0.18" :stroke-width="stroke" />
      <circle
        v-if="fill > 0" :cx="size / 2" :cy="size / 2" :r="r" fill="none" stroke="currentColor" :stroke-width="stroke"
        stroke-linecap="round" :stroke-dasharray="`${c * fill} ${c}`"
      />
    </svg>
    <HabitsHabitIcon :name="icon" :size="Math.round(size * 0.42)" />
  </span>
</template>

<style scoped>
.habit-ring { position: relative; flex: none; display: inline-grid; place-items: center; }
.ring-track { position: absolute; inset: 0; transform: rotate(-90deg); }
</style>
