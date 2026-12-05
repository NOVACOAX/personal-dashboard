<script setup lang="ts">
import type { FeedItem } from '~~/shared/types/insights'
import { LANE_LABELS, laneColor } from '~/utils/lanes'

// The day in order (chart-gallery "Everything, in order"): time, source colour with its name, title, sub-line,
// duration; photo entries add up to four thumbnails and the named people in them. Each entry is a button, so the
// feed is also the keyboard way to pick something for the detail panel.
const props = defineProps<{ items: FeedItem[]; selected: FeedItem | null; people: { id: string; name: string; personId?: number | null }[] | null }>()
defineEmits<{ select: [item: FeedItem] }>()

const SHOWN = 4
const names = computed(() => new Map((props.people ?? []).map(p => [p.id, p.name])))
const sub = (i: FeedItem) => [LANE_LABELS[i.lane], i.sub].filter(Boolean).join(' · ')
const faces = (i: FeedItem) => (i.personIds ?? []).flatMap(id => (names.value.has(id) ? [{ id, name: names.value.get(id)! }] : []))
</script>

<template>
  <ul class="feed">
    <li v-for="(item, n) in items" :key="`${item.at}-${item.lane}-${n}`">
      <button type="button" class="feed-item" :class="{ on: item === selected }" :aria-pressed="item === selected" @click="$emit('select', item)">
        <time>{{ fmtClock(item.at) }}</time>
        <i :style="{ background: laneColor(item.lane) }" aria-hidden="true" />
        <span class="t">
          <span class="ttl">{{ item.title }}</span>
          <span class="sub">{{ sub(item) }}</span>
          <span v-if="item.photoIds?.length" class="ph-row">
            <span v-for="id in item.photoIds.slice(0, SHOWN)" :key="id" class="ph"><ImgTile :src="`/api/photos/${encodeURIComponent(id)}/thumbnail`" /></span>
            <span v-if="item.photoIds.length > SHOWN" class="more">+{{ item.photoIds.length - SHOWN }}</span>
          </span>
          <span v-if="faces(item).length" class="faces"><FaceChip v-for="f in faces(item)" :key="f.id" :src="`/api/people/${encodeURIComponent(f.id)}/thumbnail`" :name="f.name" /></span>
        </span>
        <span v-if="item.minutes" class="d">{{ fmtMinutes(item.minutes) }}</span>
      </button>
    </li>
  </ul>
</template>

<style scoped>
.feed { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
/* the global button look is a filled accent button: this one is a plain row */
.feed-item { display: grid; grid-template-columns: 48px 10px minmax(0, 1fr) auto; gap: 10px; align-items: start; width: 100%; text-align: left; padding: 8px 6px; min-height: 0; background: none; color: var(--text); border: 0; border-bottom: 1px solid var(--line); border-radius: 6px; }
.feed-item:hover { background: var(--hover); }
.feed-item.on { background: var(--panel2); box-shadow: inset 2px 0 0 var(--brand); }
time { color: var(--text-muted); font-size: 12px; }
i { width: 10px; height: 10px; border-radius: 3px; margin-top: 4px; }
.t { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.ttl { font-weight: 500; overflow-wrap: anywhere; }
.sub { color: var(--text-muted); font-size: 12px; overflow-wrap: anywhere; }
.d { color: var(--soft); font-size: 12px; white-space: nowrap; }
.ph-row { display: flex; gap: 4px; margin-top: 4px; align-items: center; flex-wrap: wrap; }
.ph { width: 54px; height: 54px; }
.more { color: var(--text-muted); font-size: 12px; padding-left: 4px; }
.faces { margin-top: 4px; }
@media (max-width: 859.98px) { .feed-item { grid-template-columns: 44px 10px minmax(0, 1fr); } .d { grid-column: 3; } }
</style>
