<script setup lang="ts">
import { Check, Flag, Pencil, Plus, Trash2 } from 'lucide-vue-next'
import type { HabitCard, HabitHistory, PlantRow } from '~~/shared/types/habits'

// A habit opened from its card: a side panel on the desktop, the whole screen on a phone. Today with its quick
// action, the goal and Change goal, current and best streak, the calendar over the page's range, and for your own
// habits Edit and Delete.
const props = defineProps<{
  habit: HabitCard | null; history: HabitHistory | null; failed: boolean; plants: PlantRow[]; glassMl: number
  date: string; from: string; to: string; phrase: string
}>()
const emit = defineEmits<{ close: [] }>()
const { tap, undo, busy, change } = useHabits()
const goalOpen = ref(false)
const editOpen = ref(false)
const asking = ref(false)
const dayOpen = ref<string | null>(null)
const h = computed(() => props.habit)
const color = computed(() => (h.value ? habitColor(h.value) : 'var(--brand)'))
const isBusy = computed(() => !!h.value && busy.value.has(h.value.id))
const ticked = computed(() => !!h.value && h.value.todayLogIds.length > 0)
const hasGoal = computed(() => !!h.value && ['water', 'steps', 'reading', 'doom'].includes(h.value.kind))
const streak = computed(() => props.history?.streak ?? h.value?.streak ?? null)
const unitWord = (n: number) => (streak.value?.unit === 'weeks' ? (n === 1 ? 'week' : 'weeks') : (n === 1 ? 'day' : 'days'))
const goalLine = computed(() => {
  const x = h.value
  if (!x) return ''
  const t = x.goal.target
  switch (x.kind) {
    case 'water': return `Goal ${Math.round(t).toLocaleString('en')} ml a day · glass ${props.glassMl} ml`
    case 'steps': return `Goal ${Math.round(t).toLocaleString('en')} steps a day`
    case 'reading': return `Goal ${Math.round(t)} min a day`
    case 'doom': return `At most ${hearthMinutes(t)} a day`
    case 'plants': return 'Each plant on its own days'
    case 'workouts': return 'Follows your openGym plan'
    case 'journal': return 'Days you write in Chirp. Book entries and vault entries don\'t count.'
    default: return `${scheduleWords(x.schedule)} · your own habit`
  }
})
async function remove() {
  asking.value = false
  if (h.value && await change('DELETE', `/api/habits/${h.value.id}`, undefined, `Deleted ${h.value.name}`)) emit('close')
}
</script>

<template>
  <UiSheet :open="!!habit" @update:open="v => { if (!v) emit('close') }">
    <UiSheetContent side="right" class="habit-detail w-full max-w-none gap-0 overflow-y-auto p-0 sm:max-w-none" :style="{ '--hc': color }">
      <template v-if="h">
        <UiSheetHeader class="hd-head">
          <HabitsHabitRing :fill="ringFill(h, plants)" :color="color" :icon="h.icon" :size="44" :stroke="4" />
          <div class="min-w-0">
            <UiSheetTitle class="text-lg">{{ h.name }}</UiSheetTitle>
            <UiSheetDescription class="text-[12.5px]">{{ goalLine }}</UiSheetDescription>
          </div>
        </UiSheetHeader>
        <div class="hd-body">
          <div class="hd-today">
            <div class="flex-1">
              <small class="muted">Today</small>
              <div class="hd-big">{{ h.progressText }}</div>
            </div>
            <template v-if="h.kind === 'water'">
              <UiButton variant="outline" :disabled="isBusy" @click="tap(h, 'glass')"><Plus aria-hidden="true" />1 glass</UiButton>
              <UiButton variant="ghost" :disabled="isBusy || !h.todayLogIds.length" @click="undo(h)">Undo</UiButton>
            </template>
            <UiButton v-else-if="h.kind === 'plants'" variant="outline" :disabled="isBusy || !plants.length" @click="tap(h, 'waterAll')">Water all</UiButton>
            <template v-else-if="h.kind === 'custom'">
              <UiButton v-if="!ticked" variant="outline" :disabled="isBusy" @click="tap(h, 'tick')"><Check aria-hidden="true" />Done</UiButton>
              <UiButton v-else variant="ghost" :disabled="isBusy" @click="undo(h)">Undo</UiButton>
            </template>
          </div>
          <p v-if="h.kind === 'plants'" class="hd-note">A day counts when no plant is overdue.</p>
          <div v-if="hasGoal" class="hd-goal">
            <UiButton variant="outline" size="sm" @click="goalOpen = true"><Flag aria-hidden="true" />Change goal</UiButton>
            <small class="muted">Counts from today. Earlier days keep their goal.</small>
          </div>
          <div v-if="streak" class="hd-streaks">
            <div><small class="muted">Current streak</small><b>{{ streak.current }} {{ unitWord(streak.current) }}</b></div>
            <div><small class="muted">Best</small><b>{{ streak.best }} {{ unitWord(streak.best) }}</b></div>
          </div>
          <HabitsHabitCalendar :habit="h" :history="history" :failed="failed" :from="from" :to="to" :phrase="phrase" :selected="dayOpen" @day="d => (dayOpen = d)" />
          <div v-if="h.kind === 'custom'" class="hd-foot">
            <UiButton variant="outline" @click="editOpen = true"><Pencil aria-hidden="true" />Edit</UiButton>
            <UiButton variant="ghost" class="hd-del" @click="asking = true"><Trash2 aria-hidden="true" />Delete</UiButton>
          </div>
        </div>
        <HabitsHabitDayDialog :habit="h" :history="history" :date="dayOpen" @close="dayOpen = null" />
        <HabitsGoalForm v-if="hasGoal" v-model:open="goalOpen" :habit="h" :glass-ml="glassMl" :date="date" />
        <HabitsHabitForm v-if="h.kind === 'custom'" v-model:open="editOpen" :habit="h" @deleted="emit('close')" />
        <HabitsConfirmDelete :open="asking" :title="`Delete ${h.name}?`" text="It leaves your habits, here and in Hearth. Its history stays on the dashboard." @confirm="remove" @cancel="asking = false" />
      </template>
    </UiSheetContent>
  </UiSheet>
</template>

<style scoped>
.hd-head { flex-direction: row; align-items: center; gap: 12px; padding: 18px 56px 14px 20px; border-bottom: 1px solid var(--line); position: sticky; top: 0; background: var(--panel); z-index: 1; }
.hd-body { display: flex; flex-direction: column; gap: 16px; padding: 18px 20px 28px; }
.hd-today { border: 1px solid var(--line); border-radius: 10px; padding: 14px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.hd-big { font-size: 18px; font-weight: 600; }
.hd-note { margin: -6px 0 0; font-size: 12.5px; color: var(--text-muted); }
.hd-goal { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.hd-streaks { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.hd-streaks div { border: 1px solid var(--line); border-radius: 9px; padding: 10px 12px; }
.hd-streaks b { display: block; font-size: 20px; font-weight: 600; }
.hd-foot { display: flex; gap: 8px; border-top: 1px solid var(--line); padding-top: 14px; }
.hd-del { color: var(--bad); }
@media (max-width: 859.98px) {
  .hd-head { padding: 12px 56px 12px 16px; }
  .hd-body { padding: 16px 16px 28px; }
}
</style>

<style>
/* The panel's width on the desktop (unscoped: the sheet is teleported to <body>). On a phone it fills the screen. */
@media (min-width: 860px) {
  [data-slot='sheet-content'].habit-detail { max-width: 480px; }
}
/* The close button stays above the sticky header. */
.habit-detail > [data-slot='sheet-close'] { z-index: 2; }
</style>
