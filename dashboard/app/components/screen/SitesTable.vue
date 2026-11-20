<script setup lang="ts">
import type { SiteRow } from '~~/shared/types/screentime'

// Websites in Chrome on the Mac (domain only), with favicons and the doom tag.
defineProps<{ rows: SiteRow[] }>()
</script>

<template>
  <p v-if="!rows.length" class="m-0 text-[13px] text-muted-foreground">No website time in this range.</p>
  <div v-else class="scroll">
    <table class="tbl">
      <thead><tr><th>Site</th><th class="r">Time</th><th class="r">vs before</th></tr></thead>
      <tbody>
        <tr v-for="s in rows" :key="s.domain">
          <td><span class="site"><ScreenAppIcon :src="s.icon" :name="s.domain" :size="20" /><span class="nm">{{ s.domain }}</span><span v-if="s.doom" class="tag doom">doom</span></span></td>
          <td class="r">{{ fmtMinutes(s.minutes) }}</td>
          <td class="r"><DeltaChip v-bind="s.previous ? delta(s.minutes, s.previous, s.doom ? 'less' : 'neutral') : { text: 'new', cls: 'flat' as const }" /></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.tbl th { text-align: left; color: var(--text-muted); font-weight: 500; font-size: 12px; padding: 6px 8px; border-bottom: 1px solid var(--line); }
.tbl td { padding: 6px 8px; border-bottom: 1px solid var(--line); font-size: 12.5px; }
.r { text-align: right !important; white-space: nowrap; }
.site { display: flex; gap: 8px; align-items: center; min-width: 140px; }
.nm { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 240px; }
.doom { color: var(--c-doom); border-color: var(--c-doom); }
</style>
