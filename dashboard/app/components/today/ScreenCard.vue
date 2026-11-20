<script setup lang="ts">
import type { TodayView } from '~~/shared/types/insights'

const props = defineProps<{ today: TodayView | null; failed: boolean }>()
const total = computed(() => props.today?.tiles.find(t => t.key === 'screen')?.minutes ?? 0)
const apps = computed(() => (props.today?.screen.apps ?? []).slice(0, 6))
const max = computed(() => Math.max(1, ...apps.value.map(a => a.minutes)))
const doom = computed(() => props.today?.screen.doom)
const doomTotal = computed(() => (doom.value ? doom.value.appMinutes + doom.value.webMinutes : 0))
const over = computed(() => (doom.value ? doomTotal.value - doom.value.limitMin : 0))
</script>

<template>
  <Card title="Screen time" color="var(--c-screen)" :more="today ? fmtMinutes(total) : undefined" to="/screen-time">
    <LoadState :ready="!!today" :failed="failed" what="screen time">
      <p v-if="!apps.length" class="m-0 text-[13px] text-muted-foreground">No screen time recorded on this day.</p>
      <div v-else class="rows">
        <BarRow
          v-for="a in apps" :key="`${a.device}-${a.name}`" :name="a.name" :sub="a.doom ? `${a.device} · doom` : a.device"
          :value="fmtMinutes(a.minutes)" :pct="(a.minutes / max) * 100" :color="a.doom ? 'var(--c-doom)' : 'var(--c-screen)'"
        />
      </div>
      <div v-if="doom" class="legend">
        <span>
          <i style="background: var(--c-doom)" aria-hidden="true" />
          <span>
            Doom-scrolling {{ fmtMinutes(doomTotal) }}: iPhone apps {{ fmtMinutes(doom.appMinutes) }}, Chrome on the Mac {{ fmtMinutes(doom.webMinutes) }}
            · limit {{ fmtMinutes(doom.limitMin) }}<template v-if="over > 0">, <b class="bad">over by {{ fmtMinutes(over) }}</b></template>
          </span>
        </span>
      </div>
    </LoadState>
  </Card>
</template>
