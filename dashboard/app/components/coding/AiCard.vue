<script setup lang="ts">
import type { CodingAi } from '~~/shared/types/coding'

// The AI coding card (WakaTime's): an AI-driven ring and six tiles. Human review and follow-up are not
// in WakaTime's API, so they say so instead of showing a made-up number.
const props = defineProps<{ ai: CodingAi; sub?: string }>()
const NA = 'Not available from WakaTime'
const tiles = computed(() => {
  const a = props.ai
  return [
    { label: 'AI lines', val: compact(a.aiLines), note: 'added and removed' },
    { label: 'Your lines', val: compact(a.humanLines), note: 'added and removed' },
    { label: 'Tokens', val: compact(a.inTokens + a.outTokens), note: `${compact(a.inTokens)} in · ${compact(a.outTokens)} out · ${compact(a.cachedTokens)} cached` },
    { label: 'AI cost', val: usd(a.cost), note: '' },
    { label: 'Human review', val: a.review ? `${Math.round(a.review.pct)}%` : '–', note: a.review ? `${a.review.sessions} sessions` : NA },
    { label: 'Human follow-up', val: a.followUp ? `${Math.round(a.followUp.pct)}%` : '–', note: a.followUp ? `${a.followUp.edits} edits` : NA },
  ]
})
const ring = computed(() => `conic-gradient(var(--c-coding) 0 ${props.ai.drivenPct}%, var(--line) ${props.ai.drivenPct}% 100%)`)
</script>

<template>
  <Card title="AI coding" color="var(--c-coding)" :sub="sub ?? 'Lines, tokens and cost from WakaTime\'s AI tracking'">
    <div class="ai">
      <div class="big-ring" :style="{ background: ring }" role="img" :aria-label="`${Math.round(ai.drivenPct)}% of changed lines were AI-driven`">
        <div><span>{{ Math.round(ai.drivenPct) }}%<small>AI-driven</small></span></div>
      </div>
      <div class="ai-tiles">
        <div v-for="t in tiles" :key="t.label" class="mini">
          <span class="lbl">{{ t.label }}</span>
          <span class="val">{{ t.val }}</span>
          <span v-if="t.note" class="nt">{{ t.note }}</span>
        </div>
      </div>
    </div>
  </Card>
</template>

<style scoped>
.ai { display: flex; gap: 20px; align-items: center; }
.big-ring { width: 120px; height: 120px; border-radius: 50%; position: relative; flex: none; }
.big-ring::after { content: ''; position: absolute; inset: 10px; border-radius: 50%; background: var(--panel); }
.big-ring div { position: absolute; inset: 0; display: grid; place-items: center; z-index: 1; text-align: center; font-size: 28px; font-weight: 600; line-height: 1; }
.big-ring small { display: block; font-size: 11px; font-weight: 400; color: var(--text-muted); margin-top: 4px; }
.ai-tiles { flex: 1; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; min-width: 0; }
.mini { display: flex; flex-direction: column; gap: 2px; background: var(--panel2); border-radius: 8px; padding: 8px 10px; min-width: 0; }
.lbl { color: var(--text-muted); font-size: 11.5px; }
.val { font-size: 17px; font-weight: 600; }
.nt { color: var(--text-muted); font-size: 11px; overflow-wrap: anywhere; }
@media (max-width: 859.98px) {
  .ai { flex-direction: column; }
  .ai-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); width: 100%; }
}
</style>
