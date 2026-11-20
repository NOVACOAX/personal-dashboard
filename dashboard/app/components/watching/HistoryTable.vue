<script setup lang="ts">
import type { HistoryRow } from '~~/shared/types/watching'

// Every watch: an episode's still (70×40) or a film's poster (28×40), title, genres, time watched and how it was recorded.
const props = defineProps<{ rows: HistoryRow[]; jellyfin: string | null }>()
const today = todayLocal()
const href = (id: string) => (props.jellyfin ? `${props.jellyfin}/web/#/details?id=${encodeURIComponent(id)}` : null)
const when = (r: HistoryRow) => {
  const day = r.date === today ? 'Today' : fmtShortDate(r.date)
  return r.at ? `${day} ${fmtClock(r.at)}` : day
}
const sub = (r: HistoryRow) => (r.kind === 'film'
  ? 'Film'
  : [r.season !== null ? `S${r.season}` : null, r.episode !== null ? `E${r.episode}` : null, r.episodeTitle].filter(Boolean).join(' · '))
const watched = (r: HistoryRow) => {
  if (r.watchedMin === null) return '—'
  if (r.runtimeMin && r.watchedMin < r.runtimeMin * 0.9) return `${fmtMinutes(r.watchedMin)} of ${fmtMinutes(r.runtimeMin)}`
  return fmtMinutes(r.watchedMin)
}
</script>

<template>
  <p v-if="!rows.length" class="m-0 text-[13px] text-muted-foreground">Nothing watched in this range.</p>
  <div v-else class="scroll">
    <table class="hist">
      <thead><tr><th>When</th><th>Title</th><th class="hide-sm">Genres</th><th>Watched</th><th class="hide-sm">Recorded by</th><th /></tr></thead>
      <tbody>
        <tr v-for="(r, i) in rows" :key="`${r.itemId}-${i}`">
          <td class="when">{{ when(r) }}</td>
          <td>
            <div class="ti">
              <span class="img" :class="r.kind"><ImgTile :src="r.image" :letter="r.title" /></span>
              <span class="nm"><span>{{ r.title }}</span><small>{{ sub(r) }}</small></span>
            </div>
          </td>
          <td class="hide-sm muted">{{ r.genres.join(', ') }}</td>
          <td>{{ watched(r) }}</td>
          <td class="hide-sm muted">{{ r.recordedBy }}</td>
          <td><a v-if="href(r.itemId)" :href="href(r.itemId)!" target="_blank" rel="noopener noreferrer" class="lnk">Jellyfin ↗</a></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.hist th { text-align: left; color: var(--text-muted); font-weight: 500; font-size: 12px; padding: 6px 8px; border-bottom: 1px solid var(--line); }
.hist td { padding: 6px 8px; border-bottom: 1px solid var(--line); font-size: 12.5px; vertical-align: middle; }
.when { color: var(--text-muted); white-space: nowrap; }
.ti { display: flex; gap: 10px; align-items: center; min-width: 200px; }
.img { height: 40px; flex: none; display: block; }
.img.episode { width: 70px; }
.img.film { width: 28px; }
.nm { display: flex; flex-direction: column; min-width: 0; }
.nm small, .muted { color: var(--text-muted); }
.lnk { color: var(--c-watch); white-space: nowrap; font-size: 12px; }
@media (max-width: 859.98px) { .hide-sm { display: none; } }
</style>
