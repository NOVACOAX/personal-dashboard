<script setup lang="ts">
import type { RankRow } from '~/utils/music'

// A ranked list (spec §7 RankList): rank, image (round for artists), name, sub-line, value and movement.
defineProps<{ rows: RankRow[]; round?: boolean; empty?: string }>()
</script>

<template>
  <p v-if="!rows.length" class="m-0 text-[13px] text-muted-foreground">{{ empty ?? 'Nothing in this range.' }}</p>
  <ol v-else class="toplist">
    <li v-for="r in rows" :key="`${r.rank}-${r.name}`" class="toprow">
      <span class="rank">{{ r.rank }}</span>
      <span class="cv"><ImgTile :src="r.image" :letter="r.name" :round="round" /></span>
      <span class="nm"><span class="t">{{ r.name }}</span><span v-if="r.sub" class="s">{{ r.sub }}</span></span>
      <span class="n">
        <span v-if="r.value">{{ r.value }}</span>
        <DeltaChip v-if="r.move" :text="r.move.text" :cls="r.move.cls" />
      </span>
    </li>
  </ol>
</template>

<style scoped>
.toplist { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.toprow { display: grid; grid-template-columns: 18px 40px minmax(0, 1fr) auto; gap: 10px; align-items: center; }
.rank { color: var(--text-muted); font-size: 12px; text-align: right; }
.cv { width: 40px; height: 40px; display: block; }
.nm { min-width: 0; display: flex; flex-direction: column; }
.nm .t, .nm .s { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nm .s { color: var(--text-muted); font-size: 12px; }
.n { color: var(--soft); font-size: 12px; text-align: right; display: flex; flex-direction: column; align-items: flex-end; gap: 2px; }
</style>
