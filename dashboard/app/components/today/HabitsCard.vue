<script setup lang="ts">
import { Check, Droplet, Plus } from 'lucide-vue-next'
import type { HealthSummary } from '~~/shared/types/health'

// Today's habits as rings with their quick actions, then steps today with the split by phone and a by-hour strip.
// The same answers as the Habits page and Hearth: a tap posts, then the card shows the dashboard's new answer.
const { today, failed, busy, refresh, tap, undo } = useHabits()
onMounted(refresh)

const habits = computed(() => today.value?.habits ?? [])
const plants = computed(() => today.value?.plants ?? [])
const date = computed(() => today.value?.date ?? todayLocal())
const { data: health, refresh: refreshHealth } = useAsyncData(() => `habits-card-health-${date.value}`, () => $fetch<HealthSummary>('/api/health/summary', { query: { from: date.value, to: date.value } }), { server: false, lazy: true })
// Habits and steps refresh together each minute, so the Steps ring and "Steps today" never disagree.
useMinuteRefresh(() => Promise.all([refresh(), refreshHealth()]), () => true)
const steps = computed(() => (health.value?.todayByHour ?? []).reduce((a, b) => a + b, 0))
const hourMax = computed(() => Math.max(1, ...(health.value?.todayByHour ?? [])))
const split = computed(() => {
  const s = health.value
  const day = s?.days.at(-1)
  if (!s || !day?.steps) return ''
  return s.devices.filter(d => day.stepsByDevice[d.id]).map(d => `${d.name} ${Math.round((day.stepsByDevice[d.id]! / day.steps!) * 100)}%`).join(' · ')
})
const SHORT_NAMES = { doom: 'Doom' } as Record<string, string>
const short = (text: string, kind: string) => (kind === 'plants' ? text.replace(' plants due', ' due').replace(' plant due', ' due') : text.replace(' glasses', '').replace(' glass', ''))
</script>

<template>
  <Card title="Habits and health" color="var(--c-water)" more="See all" to="/habits">
    <p v-if="failed && !today" class="m-0 text-[13px] text-destructive" role="alert">Couldn't load your habits. Try refreshing the page.</p>
    <div v-else-if="!today" class="flex flex-col gap-2 py-1" role="status" aria-label="Loading habits">
      <UiSkeleton class="h-4 w-3/4 bg-muted-foreground/15" /><UiSkeleton class="h-4 w-1/2 bg-muted-foreground/15" />
    </div>
    <div v-else class="th">
      <div v-for="h in habits" :key="h.id" class="th-h">
        <NuxtLink :to="`/habits?habit=${h.id}`" class="th-ring" :aria-label="`${h.name}: ${h.progressText}. Open ${h.name}`">
          <HabitsHabitRing :fill="ringFill(h, plants)" :color="habitColor(h)" :icon="h.icon" :size="52" :stroke="5" />
          <span class="th-nm">{{ SHORT_NAMES[h.kind] ?? h.name }}</span>
          <small>{{ short(h.progressText, h.kind) }}</small>
        </NuxtLink>
        <UiButton v-if="h.kind === 'water'" variant="outline" size="sm" :disabled="busy.has(h.id)" aria-label="Add a glass of water" @click="tap(h, 'glass')"><Plus aria-hidden="true" />1</UiButton>
        <UiButton v-else-if="h.kind === 'plants' && plants.length" variant="outline" size="sm" :disabled="busy.has(h.id)" aria-label="Water all plants that are due" @click="tap(h, 'waterAll')"><Droplet aria-hidden="true" />All</UiButton>
        <template v-else-if="h.kind === 'custom'">
          <UiButton v-if="!h.todayLogIds.length" variant="outline" size="icon-sm" :disabled="busy.has(h.id)" :aria-label="`Mark ${h.name} done`" @click="tap(h, 'tick')"><Check /></UiButton>
          <UiButton v-else variant="ghost" size="sm" class="th-undo" :disabled="busy.has(h.id)" :aria-label="`Undo ${h.name}`" @click="undo(h)">Undo</UiButton>
        </template>
      </div>
      <NuxtLink to="/habits" class="th-steps" aria-label="Steps today: see Habits and health">
        <small>Steps today</small>
        <span class="th-v">{{ health ? steps.toLocaleString('en') : '–' }}</span>
        <span class="th-spark" aria-hidden="true"><i v-for="(v, i) in health?.todayByHour ?? []" :key="i" :style="{ height: `${Math.max(3, (v / hourMax) * 100)}%` }" /></span>
        <small v-if="split">{{ split }}</small>
      </NuxtLink>
    </div>
  </Card>
</template>

<style scoped>
.th { display: grid; grid-template-columns: repeat(auto-fit, minmax(64px, 1fr)) minmax(150px, 1.6fr); gap: 10px; align-items: start; }
.th-h { display: flex; flex-direction: column; align-items: center; gap: 6px; min-width: 0; }
.th-ring { display: flex; flex-direction: column; align-items: center; gap: 4px; text-align: center; text-decoration: none; color: inherit; min-width: 0; max-width: 100%; border-radius: 8px; padding: 2px; }
.th-ring:hover .th-nm { text-decoration: underline; }
.th-nm { font-size: 12.5px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.th small { font-size: 11.5px; line-height: 1.3; color: var(--text-muted); }
.th-undo { color: var(--good); }
.th-steps { border-left: 1px solid var(--line); padding-left: 14px; display: flex; flex-direction: column; gap: 4px; text-decoration: none; color: inherit; min-width: 0; }
.th-v { font-size: 22px; font-weight: 600; }
.th-spark { display: flex; align-items: flex-end; gap: 2px; height: 34px; }
.th-spark i { flex: 1; background: var(--c-steps); border-radius: 1px; opacity: .85; }
@media (max-width: 859.98px) {
  .th { grid-template-columns: repeat(4, minmax(0, 1fr)); row-gap: 14px; }
  .th-steps { grid-column: 1 / -1; border-left: 0; border-top: 1px solid var(--line); padding: 12px 0 0; }
}
</style>
