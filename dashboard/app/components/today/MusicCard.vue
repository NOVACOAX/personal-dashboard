<script setup lang="ts">
import type { TodayView } from '~~/shared/types/insights'
import type { NowItem } from '~~/shared/types/now'

const props = defineProps<{ today: TodayView | null; failed: boolean; now?: NowItem[]; clock?: number }>()
const minutes = computed(() => props.today?.tiles.find(t => t.key === 'music')?.minutes ?? 0)
const music = computed(() => props.today?.music)
const genres = computed(() => (music.value?.genres ?? []).slice(0, 5))
const max = computed(() => Math.max(1, ...genres.value.map(g => g.minutes)))
const artists = computed(() => (music.value?.artists ?? []).slice(0, 5))
const more = computed(() => (music.value ? `${music.value.songs} ${music.value.songs === 1 ? 'song' : 'songs'} · ${fmtMinutes(minutes.value)}` : undefined))
</script>

<template>
  <Card title="Music" color="var(--c-music)" :more="more" to="/music">
    <section v-if="now?.length" class="now-part" aria-label="Now playing">
      <h3 class="now-head">Now playing</h3>
      <NowItem v-for="i in now" :key="`${i.source}-${i.title}-${i.device}`" :item="i" :clock="clock ?? Date.now()" color="var(--c-music)" />
    </section>
    <LoadState :ready="!!today" :failed="failed" what="music">
      <p v-if="!music?.songs" class="m-0 text-[13px] text-muted-foreground">No music played on this day.</p>
      <template v-else>
        <div v-if="genres.length" class="rows">
          <BarRow v-for="g in genres" :key="g.name" :name="g.name" :value="fmtMinutes(g.minutes)" :pct="(g.minutes / max) * 100" color="var(--c-music)" />
        </div>
        <div v-if="artists.length" class="artist-cards">
          <div v-for="a in artists" :key="a.id" class="artist-card">
            <div class="cv"><ImgTile :src="a.image" :letter="a.name" round /></div>
            <span>{{ a.name }}</span>
          </div>
        </div>
      </template>
    </LoadState>
  </Card>
</template>

<style scoped>
.now-part { display: flex; flex-direction: column; gap: 12px; padding-bottom: 14px; border-bottom: 1px solid var(--line); }
.now-head { margin: 0; font-size: 12px; font-weight: 600; color: var(--text-muted); text-transform: uppercase; letter-spacing: .04em; }
.artist-cards { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; }
.artist-card { display: flex; flex-direction: column; align-items: center; gap: 6px; text-align: center; font-size: 11.5px; min-width: 0; }
.artist-card .cv { width: 100%; aspect-ratio: 1; font-size: 18px; }
.artist-card span { width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
