<script setup lang="ts">
import type { FilmMonth } from '~~/shared/types/watching'

// The range's films, one row per calendar month it touches (newest first): the month and its total on the left,
// then a strip of posters that scrolls sideways, six across on a desktop and three on a phone.
// The year shows when the months span more than one; a month with no films is one muted row.
const props = defineProps<{ months: FilmMonth[]; jellyfin: string | null }>()
const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const name = (ym: string) => NAMES[Number(ym.slice(5, 7)) - 1]!
const manyYears = computed(() => new Set(props.months.map(m => m.month.slice(0, 4))).size > 1)
const href = (id: string) => (props.jellyfin ? `${props.jellyfin}/web/#/details?id=${encodeURIComponent(id)}` : null)
const total = (m: FilmMonth) => (m.films.length ? `${m.films.length} ${m.films.length === 1 ? 'film' : 'films'} · ${fmtMinutes(m.minutes)}` : 'No films')
const length = (f: FilmMonth['films'][number]) => (f.stoppedAtMin !== null ? `stopped at ${fmtMinutes(f.stoppedAtMin)}` : f.runtimeMin !== null ? fmtMinutes(f.runtimeMin) : '')
</script>

<template>
  <div class="fm-rows">
    <div v-for="m in months" :key="m.month" class="fm-row" :class="{ 'fm-none': !m.films.length }">
      <div class="fm-label"><b>{{ name(m.month) }}{{ manyYears ? ` ${m.month.slice(0, 4)}` : '' }}</b><span>{{ total(m) }}</span></div>
      <div v-if="m.films.length" class="fm-strip" role="list" :aria-label="`Films in ${name(m.month)}`">
        <component
          :is="href(f.itemId) ? 'a' : 'div'" v-for="(f, i) in m.films" :key="`${f.itemId}-${i}`" class="fm-film" role="listitem"
          v-bind="href(f.itemId) ? { href: href(f.itemId), target: '_blank', rel: 'noopener noreferrer' } : {}"
        >
          <span class="fm-poster"><ImgTile :src="`/api/images/jellyfin/${f.itemId}`" :letter="f.title" /></span>
          <span class="fm-title">{{ f.title }}</span>
          <small>{{ Number(f.date.slice(8)) }} {{ name(m.month) }}{{ length(f) ? ` · ${length(f)}` : '' }}</small>
        </component>
      </div>
    </div>
  </div>
</template>

<style scoped>
.fm-rows { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.fm-row { display: grid; grid-template-columns: 110px minmax(0, 1fr); gap: 14px; align-items: start; min-width: 0; }
.fm-none { opacity: 0.55; }
.fm-label { display: flex; flex-direction: column; gap: 2px; font-size: 12px; color: var(--text-muted); padding-top: 2px; }
.fm-label b { color: var(--text); font-weight: 600; font-size: 13px; }
.fm-strip {
  --fm-gap: 12px;
  display: flex; gap: var(--fm-gap); overflow-x: auto; scroll-snap-type: x mandatory; min-width: 0;
  padding-bottom: 6px; overscroll-behavior-x: contain;
}
.fm-film {
  flex: 0 0 calc((100% - 5 * var(--fm-gap)) / 6); min-width: 0; scroll-snap-align: start;
  display: flex; flex-direction: column; gap: 4px; color: inherit; text-decoration: none;
}
.fm-poster { display: block; aspect-ratio: 2 / 3; }
.fm-poster :deep(.imgtile) { border-radius: 6px; }
.fm-title { font-size: 12.5px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fm-film small { color: var(--text-muted); font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
a.fm-film:hover .fm-title { text-decoration: underline; }
@media (max-width: 859.98px) {
  .fm-row { grid-template-columns: minmax(0, 1fr); gap: 6px; }
  .fm-label { flex-direction: row; gap: 8px; align-items: baseline; }
  .fm-film { flex-basis: calc((100% - 2 * var(--fm-gap)) / 3); }
}
</style>
