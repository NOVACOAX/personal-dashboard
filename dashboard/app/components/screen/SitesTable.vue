<script setup lang="ts">
import type { SiteRow } from '~~/shared/types/screentime'

// Websites in Chrome on the Mac (domain only), with favicons and the doom tag.
defineProps<{ rows: SiteRow[] }>()
</script>

<template>
  <p v-if="!rows.length" class="m-0 text-[13px] text-muted-foreground">No website time in this range.</p>
  <div v-else class="scroll">
    <UiTable class="tbl">
      <UiTableHeader><UiTableRow><UiTableHead>Site</UiTableHead><UiTableHead class="r">Time</UiTableHead><UiTableHead class="r">vs before</UiTableHead></UiTableRow></UiTableHeader>
      <UiTableBody>
        <UiTableRow v-for="s in rows" :key="s.domain">
          <UiTableCell><span class="site"><ScreenAppIcon :src="s.icon" :name="s.domain" :size="20" /><span class="nm">{{ s.domain }}</span><span v-if="s.doom" class="tag doom">doom</span></span></UiTableCell>
          <UiTableCell class="r">{{ fmtMinutes(s.minutes) }}</UiTableCell>
          <UiTableCell class="r"><DeltaChip v-bind="s.previous ? delta(s.minutes, s.previous, s.doom ? 'less' : 'neutral') : { text: 'new', cls: 'flat' as const }" /></UiTableCell>
        </UiTableRow>
      </UiTableBody>
    </UiTable>
  </div>
</template>

<style scoped>
.r { text-align: right !important; white-space: nowrap; }
.site { display: flex; gap: 8px; align-items: center; min-width: 140px; }
.nm { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 240px; }
.doom { color: var(--c-doom); border-color: var(--c-doom); }
</style>
