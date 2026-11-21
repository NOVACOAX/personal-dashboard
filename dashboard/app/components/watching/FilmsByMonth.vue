<script setup lang="ts">
import type { FilmMonth } from '~~/shared/types/watching'

// The range's films, one box per calendar month it touches (newest first); months without films are faded.
// The year shows when the months span more than one.
const props = defineProps<{ months: FilmMonth[]; jellyfin: string | null }>()
const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const name = (ym: string) => NAMES[Number(ym.slice(5, 7)) - 1]!
const manyYears = computed(() => new Set(props.months.map(m => m.month.slice(0, 4))).size > 1)
const href = (id: string) => (props.jellyfin ? `${props.jellyfin}/web/#/details?id=${encodeURIComponent(id)}` : null)
const total = (m: FilmMonth) => (m.films.length ? fmtMinutes(m.minutes) : 'No films')
</script>

<template>
  <div class="months">
    <div v-for="m in months" :key="m.month" class="month" :class="{ none: !m.films.length }">
      <div class="mh"><b>{{ name(m.month) }}{{ manyYears ? ` ${m.month.slice(0, 4)}` : '' }}</b><span>{{ total(m) }}</span></div>
      <component
        :is="href(f.itemId) ? 'a' : 'div'" v-for="(f, i) in m.films" :key="`${f.itemId}-${i}`" class="film"
        v-bind="href(f.itemId) ? { href: href(f.itemId), target: '_blank', rel: 'noopener noreferrer' } : {}"
      >
        <span class="cv"><ImgTile :src="`/api/images/jellyfin/${f.itemId}`" :letter="f.title" /></span>
        <span class="t">
          <span>{{ f.title }}</span>
          <small>{{ Number(f.date.slice(8)) }} {{ name(m.month) }} · {{ f.stoppedAtMin !== null ? `stopped at ${fmtMinutes(f.stoppedAtMin)}` : f.runtimeMin !== null ? fmtMinutes(f.runtimeMin) : '' }}</small>
        </span>
      </component>
    </div>
  </div>
</template>

<style scoped>
.months { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 10px; }
.month { background: var(--panel2); border-radius: 8px; padding: 8px; display: flex; flex-direction: column; gap: 6px; min-width: 0; min-height: 80px; }
.month.none { opacity: 0.5; }
.mh { display: flex; justify-content: space-between; font-size: 12px; color: var(--text-muted); }
.mh b { color: var(--text); font-weight: 600; }
.film { display: flex; gap: 8px; align-items: center; color: inherit; text-decoration: none; min-width: 0; }
.cv { width: 28px; height: 40px; flex: none; display: block; }
.t { display: flex; flex-direction: column; min-width: 0; font-size: 12px; }
.t span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.t small { color: var(--text-muted); font-size: 11px; }
a.film:hover .t span { text-decoration: underline; }
@media (max-width: 1100px) { .months { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
@media (max-width: 859.98px) { .months { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
