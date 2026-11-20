<script setup lang="ts">
import type { DoomRow } from '~~/shared/types/screentime'

// Doom-scrolling by app: the phone app and the website on the Mac, as one two-part bar per label.
const props = defineProps<{ rows: DoomRow[] }>()
const max = computed(() => Math.max(1, ...props.rows.map(r => r.appMin + r.webMin)))
</script>

<template>
  <p v-if="!rows.length" class="m-0 text-[13px] text-muted-foreground">No doom-scrolling in this range.</p>
  <ul v-else class="doom">
    <li v-for="r in rows" :key="r.label">
      <ScreenAppIcon :src="r.icon" :name="r.label" :size="28" />
      <span class="nm"><b>{{ r.label }}</b><small>{{ r.sub }}</small></span>
      <span class="t">{{ fmtMinutes(r.appMin + r.webMin) }}</span>
      <DeltaChip v-bind="r.previous ? delta(r.appMin + r.webMin, r.previous, 'less') : { text: 'new', cls: 'down' as const }" />
      <span class="bar" :aria-label="`Phone app ${fmtMinutes(r.appMin)}, website ${fmtMinutes(r.webMin)}`">
        <i class="app" :style="{ width: `${(r.appMin / max) * 100}%` }" /><i class="web" :style="{ width: `${(r.webMin / max) * 100}%` }" />
      </span>
    </li>
  </ul>
  <div v-if="rows.length" class="legend"><span><i style="background: var(--c-doom)" />Phone app</span><span><i class="webkey" />Website on the Mac</span></div>
</template>

<style scoped>
.doom { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.doom li { display: grid; grid-template-columns: 28px minmax(0, 1fr) auto auto; gap: 4px 10px; align-items: center; }
.nm { display: flex; flex-direction: column; min-width: 0; }
.nm b { font-weight: 500; }
.nm small { color: var(--text-muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.t { font-size: 13px; }
.bar { grid-column: 2 / -1; display: flex; height: 6px; background: var(--panel2); border-radius: 3px; overflow: hidden; }
.bar i { display: block; height: 100%; }
.app { background: var(--c-doom); }
.web, .webkey { background: color-mix(in srgb, var(--c-doom) 45%, var(--panel2)); }
.legend { margin-top: 4px; }
</style>
