<script setup lang="ts">
import type { NowItem } from '~~/shared/types/now'
import { fmtElapsed, nowMeta, nowProgress } from '~/utils/now'

// One playing item: art, title (a link into the source when there is one), subtitle, device and source,
// then a progress bar with times. Live TV says "Live" instead of a bar; a paused item says "Paused".
const props = defineProps<{ item: NowItem; clock: number; color: string }>()
const live = computed(() => props.item.durationMs === null)
const at = computed(() => nowProgress(props.item, props.clock))
const pct = computed(() => (props.item.durationMs ? Math.min(100, (at.value / props.item.durationMs) * 100) : 0))
const times = computed(() => (props.item.durationMs ? `${fmtElapsed(at.value)} / ${fmtElapsed(props.item.durationMs)}` : ''))
const state = computed(() => (props.item.isPlaying ? null : 'Paused'))
</script>

<template>
  <div class="now-row">
    <div class="nw-art"><ImgTile :src="item.image" :letter="item.title" /></div>
    <div class="nw-txt">
      <a v-if="item.link" class="nw-title" :href="item.link" target="_blank" rel="noopener noreferrer">{{ item.title }}</a>
      <b v-else class="nw-title">{{ item.title }}</b>
      <small v-if="item.subtitle">{{ item.subtitle }}</small>
      <small>{{ nowMeta(item) }}</small>
    </div>
    <div class="nw-bar">
      <template v-if="live">
        <span class="nw-live" :style="{ color }">{{ state ?? 'Live' }}</span>
      </template>
      <template v-else>
        <div class="nw-meter" role="progressbar" :aria-valuenow="Math.round(pct)" aria-valuemin="0" aria-valuemax="100" :aria-label="`${item.title} progress`">
          <div :style="{ width: `${pct}%`, background: color, opacity: item.isPlaying ? 1 : 0.5 }" />
        </div>
        <span class="nw-times">{{ state ? `${state} · ` : '' }}{{ times }}</span>
      </template>
    </div>
  </div>
</template>

<style scoped>
.now-row { display: grid; grid-template-columns: 56px minmax(0, 1fr); grid-template-areas: 'art txt' 'art bar'; column-gap: 12px; row-gap: 6px; align-items: center; }
.nw-art { grid-area: art; width: 56px; height: 56px; font-size: 20px; align-self: start; }
.nw-txt { grid-area: txt; min-width: 0; display: flex; flex-direction: column; }
.nw-title { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: inherit; text-decoration: none; }
a.nw-title:hover { text-decoration: underline; }
.nw-txt small { color: var(--text-muted); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nw-bar { grid-area: bar; display: flex; align-items: center; gap: 10px; min-width: 0; }
.nw-meter { flex: 1; height: 4px; background: var(--line); border-radius: 2px; overflow: hidden; }
.nw-meter > div { height: 100%; border-radius: 2px; transition: width 1s linear; }
.nw-times { font-size: 12px; color: var(--text-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.nw-live { font-size: 12px; font-weight: 600; }
@media (max-width: 859.98px) {
  .now-row { grid-template-areas: 'art txt' 'bar bar'; }
}
@media (prefers-reduced-motion: reduce) { .nw-meter > div { transition: none; } }
</style>
