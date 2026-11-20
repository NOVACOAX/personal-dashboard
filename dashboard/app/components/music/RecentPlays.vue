<script setup lang="ts">
import type { Play } from '~~/shared/types/music'

// The newest plays: cover, song, artist, album, how long it played (or "skipped") and the source.
const props = defineProps<{ plays: Play[] }>()
const { slot } = useSlotColors()
const today = todayLocal()
const when = (iso: string) => (localDateOf(iso) === today ? fmtClock(iso) : `${fmtShortDate(localDateOf(iso)).replace(/^\w+ /, '')} ${fmtClock(iso)}`)
const played = (p: Play) => (p.source === 'youtube' && p.minutes === 0 ? '–' : `${fmtMinSec(p.minutes)}${p.skipped ? ' · skipped' : ''}`)
const rows = computed(() => props.plays.map(p => ({ ...p, when: when(p.at), played: played(p) })))
</script>

<template>
  <p v-if="!plays.length" class="m-0 text-[13px] text-muted-foreground">No plays in this range.</p>
  <div v-else class="scroll">
    <table class="plays">
      <thead><tr><th>When</th><th>Song</th><th class="hide-sm">Album</th><th>Played</th><th>Source</th></tr></thead>
      <tbody>
        <tr v-for="(p, i) in rows" :key="`${p.at}-${i}`">
          <td class="when">{{ p.when }}</td>
          <td>
            <div class="song">
              <span class="cv"><ImgTile :src="p.image" :letter="p.title" /></span>
              <span class="nm"><span>{{ p.title }}</span><small>{{ p.artists.join(', ') || 'Unknown artist' }}</small></span>
            </div>
          </td>
          <td class="hide-sm muted">{{ p.album ?? '' }}</td>
          <td :class="{ muted: p.skipped }">{{ p.played }}</td>
          <td><span class="chip"><i :style="{ background: slot(MUSIC_SLOTS[p.source]) }" aria-hidden="true" />{{ MUSIC_LABELS[p.source] }}</span></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.plays th { text-align: left; color: var(--text-muted); font-weight: 500; font-size: 12px; padding: 6px 8px; border-bottom: 1px solid var(--line); }
.plays td { padding: 6px 8px; border-bottom: 1px solid var(--line); font-size: 12.5px; vertical-align: middle; }
.when { color: var(--text-muted); white-space: nowrap; }
.song { display: flex; align-items: center; gap: 10px; min-width: 180px; }
.cv { width: 32px; height: 32px; flex: none; display: block; }
.nm { display: flex; flex-direction: column; min-width: 0; }
.nm small { color: var(--text-muted); }
.muted { color: var(--text-muted); }
.chip { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; font-size: 12px; }
.chip i { width: 8px; height: 8px; border-radius: 2px; }
@media (max-width: 859.98px) { .hide-sm { display: none; } }
</style>
