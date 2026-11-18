<script setup lang="ts">
// The label always accompanies the optional source colour dot, so colour is never the only cue.
defineProps<{
  label: string
  value: string
  delta?: { text: string; cls: 'up' | 'down' | 'flat' }
  note?: string
  color?: string
}>()
</script>

<template>
  <div class="tile">
    <div class="lbl"><i v-if="color" :style="{ background: color }" aria-hidden="true" />{{ label }}</div>
    <div class="val">{{ value }}</div>
    <div v-if="delta || note" class="note"><DeltaChip v-if="delta" :text="delta.text" :cls="delta.cls" /> {{ note }}</div>
  </div>
</template>
