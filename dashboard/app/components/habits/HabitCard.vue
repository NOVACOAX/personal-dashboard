<script setup lang="ts">
import { Check, Flame, Plus, Droplet } from 'lucide-vue-next'
import type { HabitCard, PlantRow } from '~~/shared/types/habits'
import type { TapKind } from '~/utils/habitTaps'

// One habit today: ring, progress line, streak, this week's dots and its quick action. Clicking the card (not a
// button on it) or its name opens the habit.
const props = defineProps<{ card: HabitCard; plants: PlantRow[]; busy: boolean }>()
const emit = defineEmits<{ open: []; tap: [kind: TapKind]; undo: [] }>()
const color = computed(() => habitColor(props.card))
const action = computed(() => quickAction(props.card))
const ticked = computed(() => props.card.kind === 'custom' && props.card.todayLogIds.length > 0)
const WD = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
const WORDS = { met: 'met', missed: 'missed', notDue: 'not due', open: 'today, open' } as const
function onCard(e: MouseEvent) {
  // A click on a button, or beside one in the actions row (a disabled button passes its click to its parent), never opens.
  if ((e.target as HTMLElement).closest('button, .hc-acts')) return
  emit('open')
}
</script>

<template>
  <div class="habit-card" :style="{ '--hc': color }" @click="onCard">
    <div class="hc-top">
      <HabitsHabitRing :fill="ringFill(card, plants)" :color="color" :icon="card.icon" />
      <div class="hc-body">
        <div class="hc-name">
          <button type="button" class="hc-open" @click="emit('open')">{{ card.name }}</button>
          <span class="hc-streak" :title="`Current streak, best ${card.streak.best}`"><Flame :size="14" aria-hidden="true" />{{ streakWords(card.streak) }}</span>
        </div>
        <div class="hc-prog">{{ card.progressText }}</div>
      </div>
    </div>
    <div class="hc-dots" role="img" :aria-label="`This week: ${card.week.map((s, i) => `${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i]} ${WORDS[s]}`).join(', ')}`">
      <b v-for="(w, i) in WD" :key="`l${i}`" aria-hidden="true">{{ w }}</b>
      <span v-for="(s, i) in card.week" :key="`d${i}`" class="hc-dot" :class="s" aria-hidden="true" />
    </div>
    <div class="hc-acts">
      <template v-if="action.kind === 'glass'">
        <UiButton variant="outline" size="sm" :disabled="busy" :aria-label="`Add a glass of water`" @click="emit('tap', 'glass')"><Plus aria-hidden="true" /><span class="hc-t">1 glass</span></UiButton>
        <UiButton variant="ghost" size="sm" :disabled="busy || !card.todayLogIds.length" @click="emit('undo')">Undo</UiButton>
      </template>
      <UiButton v-else-if="action.kind === 'waterAll'" variant="outline" size="sm" :disabled="busy || !plants.length" aria-label="Water all plants that are due" @click="emit('tap', 'waterAll')">
        <Droplet aria-hidden="true" /><span class="hc-t">Water all</span>
      </UiButton>
      <template v-else-if="action.kind === 'tick'">
        <template v-if="ticked">
          <span class="hc-done"><Check :size="15" aria-hidden="true" /><span class="hc-t">Done</span></span>
          <UiButton variant="ghost" size="sm" :disabled="busy" :aria-label="`Undo ${card.name}`" @click="emit('undo')">Undo</UiButton>
        </template>
        <UiButton v-else variant="outline" size="sm" :disabled="busy" :aria-label="`Mark ${card.name} done`" @click="emit('tap', 'tick')"><Check aria-hidden="true" /><span class="hc-t">Done</span></UiButton>
      </template>
      <span v-else class="hc-auto">Fills in by itself</span>
    </div>
  </div>
</template>

<style scoped>
.habit-card { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 16px; display: flex; flex-direction: column; gap: 12px; cursor: pointer; min-width: 0; transition: border-color .15s, background-color .15s; }
.habit-card:hover { border-color: var(--line2); background: color-mix(in srgb, var(--hover) 40%, var(--panel)); }
.hc-top { display: flex; gap: 12px; align-items: center; min-width: 0; }
.hc-body { flex: 1; min-width: 0; }
.hc-name { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.hc-open { font: inherit; font-weight: 600; font-size: 14.5px; color: var(--text); background: none; border: 0; padding: 0; cursor: pointer; text-align: left; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.hc-open:hover { text-decoration: underline; }
.hc-streak { display: inline-flex; align-items: center; gap: 3px; font-size: 12.5px; color: var(--text-muted); white-space: nowrap; }
.hc-streak svg { color: var(--c-workout); }
.hc-prog { font-size: 13px; color: var(--soft); }
.hc-dots { display: grid; grid-template-columns: repeat(7, 16px); gap: 2px 6px; }
.hc-dots b { font-weight: 500; font-size: 10px; color: var(--text-muted); text-align: center; }
.hc-dot { width: 14px; height: 14px; border-radius: 50%; margin: 0 1px; box-sizing: border-box; }
.hc-dot.met { background: var(--hc); }
.hc-dot.missed { border: 2px solid var(--hc); opacity: .55; }
.hc-dot.notDue { background: var(--line2); transform: scale(.5); }
.hc-dot.open { background: linear-gradient(90deg, var(--hc) 50%, transparent 50%); border: 2px solid var(--hc); }
.hc-acts { display: flex; gap: 6px; align-items: center; min-height: 32px; margin-top: auto; }
.hc-auto { color: var(--text-muted); font-size: 12px; }
.hc-done { display: inline-flex; align-items: center; gap: 4px; color: var(--good); font-size: 13px; font-weight: 500; padding: 0 6px; }
@media (max-width: 859.98px) {
  .habit-card { flex-direction: row; align-items: center; padding: 12px; gap: 12px; }
  .hc-top { flex: 1; }
  .hc-dots, .hc-auto { display: none; }
  .hc-acts { margin-top: 0; flex: none; }
  .hc-t { display: none; }
}
</style>
