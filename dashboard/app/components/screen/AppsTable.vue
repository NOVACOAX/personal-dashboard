<script setup lang="ts">
import type { AppRow } from '~~/shared/types/screentime'

// Apps by time with their real icons (Mac apps from the helper, iPhone apps from the App Store).
defineProps<{ rows: AppRow[] }>()
</script>

<template>
  <p v-if="!rows.length" class="m-0 text-[13px] text-muted-foreground">No app time in this range.</p>
  <div v-else class="scroll">
    <UiTable class="tbl">
      <UiTableHeader><UiTableRow><UiTableHead>App</UiTableHead><UiTableHead>Device</UiTableHead><UiTableHead class="r">Time</UiTableHead><UiTableHead class="r">vs before</UiTableHead></UiTableRow></UiTableHeader>
      <UiTableBody>
        <UiTableRow v-for="a in rows" :key="`${a.device}-${a.bundleId}`">
          <UiTableCell><span class="app-cell"><ScreenAppIcon :src="a.icon" :name="a.name" /><span class="nm">{{ a.name }}</span></span></UiTableCell>
          <UiTableCell class="muted">{{ a.device }}</UiTableCell>
          <UiTableCell class="r">{{ fmtMinutes(a.minutes) }}</UiTableCell>
          <UiTableCell class="r"><DeltaChip v-bind="a.previous ? delta(a.minutes, a.previous, 'less') : { text: 'new', cls: 'flat' as const }" /></UiTableCell>
        </UiTableRow>
      </UiTableBody>
    </UiTable>
  </div>
</template>

<style scoped>
.r { text-align: right !important; white-space: nowrap; }
.app-cell { display: flex; gap: 10px; align-items: center; min-width: 160px; }
.nm { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 260px; }
.muted { color: var(--text-muted); }
</style>
