<script setup lang="ts">
import type { TodayView } from '~~/shared/types/insights'

const props = defineProps<{ today: TodayView | null; failed: boolean; jellyfin: string | null }>()
const minutes = computed(() => props.today?.tiles.find(t => t.key === 'watching')?.minutes ?? 0)
const items = computed(() => (props.today?.watching ?? []).slice(0, 3))
const href = (id: string) => (props.jellyfin ? `${props.jellyfin}/web/#/details?id=${encodeURIComponent(id)}` : null)
</script>

<template>
  <Card title="Watching" color="var(--c-watch)" :more="today ? `${fmtMinutes(minutes)} on this day` : undefined" to="/watching">
    <LoadState :ready="!!today" :failed="failed" what="what you're watching">
      <p v-if="!items.length" class="m-0 text-[13px] text-muted-foreground">Nothing in progress. Shows and films you stop partway through in the last 7 days appear here.</p>
      <template v-else>
        <component :is="href(w.itemId) ? 'a' : 'div'" v-for="w in items" :key="w.itemId" class="wl" v-bind="href(w.itemId) ? { href: href(w.itemId), target: '_blank', rel: 'noopener noreferrer' } : {}">
          <div class="cv"><ImgTile :src="`/api/images/jellyfin/${encodeURIComponent(w.itemId)}`" :letter="w.title" /></div>
          <div class="txt">
            <b>{{ w.title }}</b>
            <small>{{ w.sub }}</small>
            <div class="meter"><div :style="{ width: `${Math.round(Math.min(1, Math.max(0, w.progress)) * 100)}%`, background: 'var(--c-watch)' }" /></div>
          </div>
        </component>
        <div class="m-0 text-[13px] text-muted-foreground no-pull">{{ jellyfin ? 'Click one to continue it in Jellyfin.' : 'Connect Jellyfin in Settings to open these there.' }}</div>
      </template>
    </LoadState>
  </Card>
</template>

<style scoped>
/* progress bar under each title */
.meter { height: 4px; background: var(--line); border-radius: 2px; overflow: hidden; margin-top: 6px; }
.meter > div { height: 100%; border-radius: 2px; }
.wl { display: grid; grid-template-columns: 46px minmax(0, 1fr); gap: 10px; align-items: center; text-decoration: none; color: inherit; }
a.wl:hover b { text-decoration: underline; }
.cv { width: 46px; height: 66px; font-size: 18px; }
.txt { min-width: 0; }
.txt b { font-weight: 600; display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.txt small { color: var(--text-muted); font-size: 12px; display: block; }
.no-pull { margin: 0; }
</style>
