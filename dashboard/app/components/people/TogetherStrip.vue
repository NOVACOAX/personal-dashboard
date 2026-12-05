<script setup lang="ts">
import { type TogetherBar, MONTHS, spanLabel, togetherBars } from '~/utils/people'

// The profile's signature (people redesign §2): how many photos together and over what span, then a bar per month
// (per year past two years) with empty months left empty. A bar filters the photos below; tapping it again clears.
type Filter = { month?: string; year?: number }
const props = defineProps<{ perMonth: { month: string; photos: number }[]; total: number; first: string; last: string; modelValue: Filter }>()
const emit = defineEmits<{ 'update:modelValue': [Filter] }>()

const bars = computed(() => togetherBars(props.perMonth))
const byYear = computed(() => bars.value[0]?.filter.year !== undefined)
const on = (b: TogetherBar) => (b.filter.month ?? b.filter.year) === (props.modelValue.month ?? props.modelValue.year)
const pick = (b: TogetherBar) => emit('update:modelValue', on(b) ? {} : b.filter)
const fullLabel = (b: TogetherBar) => b.filter.month ? `${MONTHS[Number(b.filter.month.slice(5, 7)) - 1]} ${b.filter.month.slice(0, 4)}` : b.label

const span = computed(() => spanLabel(props.first, props.last))
const count = computed(() => `${props.total.toLocaleString('en-GB')} photo${props.total === 1 ? '' : 's'} together`)
</script>

<template>
  <section class="ts" aria-label="Photos together">
    <p class="sum"><b>{{ count }}</b><span>{{ span }}<template v-if="bars.length > 1"> · tap a {{ byYear ? 'year' : 'month' }} to see its photos</template></span></p>
    <div v-if="bars.length > 1" class="bars" :style="{ '--n': bars.length }">
      <button
        v-for="b in bars" :key="b.key" type="button" class="bar" :class="{ on: on(b) }" :disabled="!b.photos"
        :aria-pressed="on(b)" :aria-label="`${fullLabel(b)}, ${b.photos} photo${b.photos === 1 ? '' : 's'}`" @click="pick(b)"
      >
        <span class="n">{{ b.photos || '' }}</span>
        <span class="col"><span v-if="b.photos" class="fill" :style="{ height: `${Math.max(4, b.pct)}%` }" /></span>
        <span class="m">{{ b.label }}</span>
      </button>
    </div>
  </section>
</template>

<style scoped>
.ts { background: var(--panel); border: 1px solid var(--line); border-radius: 14px; padding: 16px 18px 12px; display: flex; flex-direction: column; gap: 12px; }
.sum { margin: 0; display: flex; align-items: baseline; gap: 4px 12px; flex-wrap: wrap; }
.sum b { font-size: 22px; font-weight: 600; letter-spacing: -0.02em; }
.sum span { color: var(--text-muted); font-size: 13px; }
.bars { display: grid; grid-template-columns: repeat(var(--n), minmax(22px, 1fr)); gap: 6px; height: 118px; overflow-x: auto; max-width: calc(var(--n) * 84px); }
.bar { display: flex; flex-direction: column; align-items: stretch; gap: 3px; background: none; border: 0; padding: 0; cursor: pointer; min-width: 0; color: inherit; font: inherit; border-radius: 6px; }
.bar:disabled { cursor: default; }
.bar:focus-visible { outline: 2px solid var(--c-photo); outline-offset: 2px; }
.col { flex: 1; display: flex; align-items: flex-end; border-radius: 6px; background: var(--panel2); overflow: hidden; }
.fill { width: 100%; background: color-mix(in oklab, var(--c-photo) 55%, var(--panel)); border-radius: 6px 6px 0 0; transition: background 0.15s ease; }
.bar:not(:disabled):hover .fill, .bar.on .fill { background: var(--c-photo); }
.n, .m { font-size: 11px; color: var(--text-muted); text-align: center; font-variant-numeric: tabular-nums; white-space: nowrap; }
.n { height: 14px; }
.bar.on .m { color: var(--text); font-weight: 600; }
@media (max-width: 859.98px) {
  .ts { padding: 14px 14px 10px; }
  .sum b { font-size: 19px; }
  .bars { height: 104px; gap: 4px; }
}
@media (prefers-reduced-motion: reduce) { .fill { transition: none; } }
</style>
