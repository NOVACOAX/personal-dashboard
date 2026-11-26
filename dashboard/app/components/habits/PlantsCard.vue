<script setup lang="ts">
import { Check, Droplet, Plus, Sprout } from 'lucide-vue-next'
import type { HabitCard, PlantRow } from '~~/shared/types/habits'

// The plants: how often each needs water, when it last had it and when it's next due. Watered does one plant,
// Water all every plant that's due. Clicking a plant edits it.
const props = defineProps<{ plants: PlantRow[]; habit: HabitCard | undefined; date: string }>()
const { tap, busy } = useHabits()
const editing = ref<PlantRow | null>(null)
const formOpen = ref(false)
const due = computed(() => props.plants.filter(p => p.dueInDays <= 0).length)
const isBusy = computed(() => !props.habit || busy.value.has(props.habit.id))
function edit(p: PlantRow | null) { editing.value = p; formOpen.value = true }
</script>

<template>
  <Card title="Plants" color="var(--c-plant)">
    <template #more>
      <UiButton v-if="plants.length" variant="outline" size="sm" :disabled="isBusy" @click="habit && tap(habit, 'waterAll')">
        <Droplet aria-hidden="true" />{{ due ? `Water all (${due} due)` : 'Water all' }}
      </UiButton>
    </template>
    <p v-if="!plants.length" class="m-0 text-[13px] text-muted-foreground">No plants yet. Add one and it's due today, then every few days after you water it.</p>
    <ul v-else class="plant-list">
      <li v-for="p in plants" :key="p.id">
        <span class="pl-ic"><Sprout :size="17" aria-hidden="true" /></span>
        <button type="button" class="pl-name" :aria-label="`Edit ${p.name}`" @click="edit(p)">
          <b>{{ p.name }}</b><small>Every {{ p.everyDays }} {{ p.everyDays === 1 ? 'day' : 'days' }} · {{ wateredWords(p.lastWatered, date) }}</small>
        </button>
        <span class="pl-due" :class="p.dueInDays < 0 ? 'late' : p.dueInDays === 0 ? 'today' : 'later'">{{ dueWords(p.dueInDays) }}</span>
        <UiButton v-if="p.dueInDays <= 0" variant="outline" size="sm" :disabled="isBusy" :aria-label="`Watered ${p.name}`" @click="habit && tap(habit, 'watered', p.id)">Watered</UiButton>
        <span v-else class="pl-ok" :title="`${p.name} isn't due yet`"><Check :size="16" aria-hidden="true" /></span>
      </li>
    </ul>
    <div><UiButton variant="ghost" size="sm" class="-ml-2" @click="edit(null)"><Plus aria-hidden="true" />Add plant</UiButton></div>
    <HabitsPlantForm v-model:open="formOpen" :plant="editing" />
  </Card>
</template>

<style scoped>
.plant-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.plant-list li { display: grid; grid-template-columns: 32px minmax(0, 1fr) auto auto; gap: 10px; align-items: center; padding: 9px 0; border-bottom: 1px solid var(--line); }
.plant-list li:last-child { border-bottom: 0; }
.pl-ic { width: 32px; height: 32px; border-radius: 8px; display: grid; place-items: center; color: var(--c-plant); background: color-mix(in srgb, var(--c-plant) 14%, var(--panel)); }
.pl-name { display: flex; flex-direction: column; min-width: 0; text-align: left; font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; }
.pl-name b { font-weight: 500; }
.pl-name:hover b { text-decoration: underline; }
.pl-name small { font-size: 12px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pl-due { font-size: 12.5px; white-space: nowrap; }
.pl-due.late { color: var(--bad); font-weight: 500; }
.pl-due.today { color: var(--c-plant); font-weight: 500; }
.pl-due.later { color: var(--text-muted); }
.pl-ok { width: 32px; display: grid; place-items: center; color: var(--good); }
</style>
