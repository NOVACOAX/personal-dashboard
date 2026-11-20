<script setup lang="ts">
import type { EChartsOption } from 'echarts'
import type { MusicSummary } from '~~/shared/types/music'
import { DONUT_RADIUS } from '~/utils/charts'

// Genres as a pie with a legend: share of genre time and the change in points against the period before.
const props = defineProps<{ genres: MusicSummary['genres'] }>()
const { rank, other } = useSlotColors()
const rows = computed(() => props.genres.map((g, i) => ({
  ...g,
  color: g.name === 'Other' ? other() : rank(i),
  move: g.previousShare === 0 && g.name !== 'Other' ? { text: 'new', cls: 'up' as const } : pointsDelta(g.share, g.previousShare, 'neutral'),
})))
const option = computed<EChartsOption>(() => ({
  tooltip: {
    trigger: 'item',
    formatter: (p: unknown) => {
      const x = p as { dataIndex: number }
      const g = rows.value[x.dataIndex]!
      return `${g.name} · <b>${g.share}%</b><br>Time ${fmtMinutes(g.minutes)}<br>Period before ${g.previousShare}%`
    },
  },
  series: [{ type: 'pie', radius: [...DONUT_RADIUS], label: { show: false }, data: rows.value.map(r => ({ name: r.name, value: r.minutes, itemStyle: { color: r.color } })) }],
}))
</script>

<template>
  <p v-if="!rows.length" class="m-0 text-[13px] text-muted-foreground">No genres in this range yet. They come from MusicBrainz (looked up a few dozen artists an hour, most played first) and from Jellyfin songs.</p>
  <div v-else class="pie-wrap">
    <div class="pie"><Echart :option="option" :height="200" /></div>
    <ul class="gl" aria-label="Genres">
      <li v-for="g in rows" :key="g.name">
        <i :style="{ background: g.color }" aria-hidden="true" /><span class="n">{{ g.name }}</span>
        <span class="v">{{ g.share }}%</span><DeltaChip :text="g.move.text" :cls="g.move.cls" />
      </li>
    </ul>
  </div>
</template>

<style scoped>
.pie-wrap { display: flex; gap: 16px; align-items: center; flex-wrap: wrap; }
.pie { width: 200px; flex: none; }
.gl { list-style: none; margin: 0; padding: 0; display: grid; gap: 5px; flex: 1; min-width: 180px; }
.gl li { display: grid; grid-template-columns: 10px minmax(0, 1fr) auto auto; gap: 8px; align-items: center; font-size: 12.5px; }
.gl i { width: 9px; height: 9px; border-radius: 2px; }
.n { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-transform: capitalize; }
.v { color: var(--soft); }
</style>
