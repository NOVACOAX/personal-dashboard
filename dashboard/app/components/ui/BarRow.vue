<script setup lang="ts">
// Name, value and a thin bar. `pct` is the bar width, 0 to 100.
const props = defineProps<{ name: string; value: string; pct: number; color?: string; sub?: string }>()
const width = computed(() => `${Math.min(100, Math.max(0, props.pct))}%`)
</script>

<template>
  <div class="hrow">
    <span class="name">{{ name }} <span v-if="sub" class="sub">{{ sub }}</span></span>
    <span class="num">{{ value }}</span>
    <div class="hbar"><div :style="{ width, background: color ?? 'var(--brand)' }" /></div>
  </div>
</template>

<style scoped>
.hrow { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 10px; align-items: center; }
.name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sub { color: var(--text-muted); font-size: 11.5px; }
.num { color: var(--soft); font-size: 12px; text-align: right; }
.hbar { grid-column: 1 / -1; height: 6px; background: var(--panel2); border-radius: 3px; overflow: hidden; }
.hbar > div { height: 100%; border-radius: 3px; }
</style>
