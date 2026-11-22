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
  : r.kind === 'tv' ? 'Live TV'
  : r.kind === 'youtube' ? (r.episodeTitle ?? 'YouTube')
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
    <UiTable class="hist">
      <UiTableHeader><UiTableRow><UiTableHead>When</UiTableHead><UiTableHead>Title</UiTableHead><UiTableHead class="hide-sm">Genres</UiTableHead><UiTableHead>Watched</UiTableHead><UiTableHead class="hide-sm">Recorded by</UiTableHead><UiTableHead /></UiTableRow></UiTableHeader>
      <UiTableBody>
        <UiTableRow v-for="(r, i) in rows" :key="`${r.itemId}-${i}`">
          <UiTableCell class="when">{{ when(r) }}</UiTableCell>
          <UiTableCell>
            <div class="ti">
              <span class="img" :class="r.kind"><ImgTile :src="r.image" :letter="r.title" /></span>
              <span class="nm"><span>{{ r.title }}</span><small>{{ sub(r) }}</small></span>
            </div>
          </UiTableCell>
          <UiTableCell class="hide-sm muted">{{ r.genres.join(', ') }}</UiTableCell>
          <UiTableCell>{{ watched(r) }}</UiTableCell>
          <UiTableCell class="hide-sm muted">{{ r.recordedBy }}</UiTableCell>
          <UiTableCell>
            <a v-if="r.kind === 'youtube' && r.link" :href="r.link" target="_blank" rel="noopener noreferrer" class="lnk">YouTube ↗</a>
            <a v-else-if="r.kind !== 'youtube' && href(r.itemId)" :href="href(r.itemId)!" target="_blank" rel="noopener noreferrer" class="lnk">Jellyfin ↗</a>
          </UiTableCell>
        </UiTableRow>
      </UiTableBody>
    </UiTable>
  </div>
</template>

<style scoped>
.when { color: var(--text-muted); white-space: nowrap; }
.ti { display: flex; gap: 10px; align-items: center; min-width: 200px; }
.img { height: 40px; flex: none; display: block; }
.img.episode { width: 70px; }
.img.tv { width: 40px; }
.img.youtube { width: 70px; }
.img.film { width: 28px; }
.nm { display: flex; flex-direction: column; min-width: 0; }
.nm small, .muted { color: var(--text-muted); }
.lnk { color: var(--c-watch); white-space: nowrap; font-size: 12px; }
@media (max-width: 859.98px) { .hide-sm { display: none; } }
</style>
