<script setup lang="ts">
import type { AppRow } from '~~/shared/types/screentime'

// Apps by time with their real icons (Mac apps from the helper, iPhone apps from the App Store).
defineProps<{ rows: AppRow[] }>()
</script>

<template>
  <p v-if="!rows.length" class="m-0 text-[13px] text-muted-foreground">No app time in this range.</p>
  <div v-else class="scroll">
    <table class="tbl">
      <thead><tr><th>App</th><th>Device</th><th class="r">Time</th><th class="r">vs before</th></tr></thead>
      <tbody>
        <tr v-for="a in rows" :key="`${a.device}-${a.bundleId}`">
          <td><span class="app-cell"><ScreenAppIcon :src="a.icon" :name="a.name" /><span class="nm">{{ a.name }}</span></span></td>
          <td class="muted">{{ a.device }}</td>
          <td class="r">{{ fmtMinutes(a.minutes) }}</td>
          <td class="r"><DeltaChip v-bind="a.previous ? delta(a.minutes, a.previous, 'less') : { text: 'new', cls: 'flat' as const }" /></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.tbl th { text-align: left; color: var(--text-muted); font-weight: 500; font-size: 12px; padding: 6px 8px; border-bottom: 1px solid var(--line); }
.tbl td { padding: 6px 8px; border-bottom: 1px solid var(--line); font-size: 12.5px; }
.r { text-align: right !important; white-space: nowrap; }
.app-cell { display: flex; gap: 10px; align-items: center; min-width: 160px; }
.nm { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 260px; }
.muted { color: var(--text-muted); }
</style>
