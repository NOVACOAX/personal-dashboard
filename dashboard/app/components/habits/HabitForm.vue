<script setup lang="ts">
import { Minus, Plus, Trash2 } from 'lucide-vue-next'
import type { HabitCard, HabitSchedule } from '~~/shared/types/habits'

// New habit, or edit one of your own: name, icon (Hearth's twelve) and how often. Editing can delete (with a confirm).
const props = defineProps<{ habit: HabitCard | null }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ deleted: [] }>()
const { change, saving } = useHabits()
const name = ref('')
const icon = ref<string>(OWN_HABIT_ICONS[0])
const repeat = ref<HabitSchedule['type']>('daily')
const days = ref<number[]>([1, 3, 5])
const n = ref(3)
const asking = ref(false)
watch(open, (v) => {
  if (!v) return
  const h = props.habit
  name.value = h?.name ?? ''
  icon.value = h?.icon ?? OWN_HABIT_ICONS[0]
  repeat.value = h?.schedule.type ?? 'daily'
  days.value = h?.schedule.type === 'weekdays' ? [...h.schedule.days] : [1, 3, 5]
  n.value = h?.schedule.type === 'perWeek' ? h.schedule.n : 3
}, { immediate: true })
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const toggleDay = (d: number) => { days.value = days.value.includes(d) ? days.value.filter(x => x !== d) : [...days.value, d].sort() }
const schedule = computed<HabitSchedule>(() => (repeat.value === 'weekdays' ? { type: 'weekdays', days: days.value } : repeat.value === 'perWeek' ? { type: 'perWeek', n: n.value } : { type: 'daily' }))
const valid = computed(() => name.value.trim().length > 0 && name.value.trim().length <= 60 && (repeat.value !== 'weekdays' || days.value.length > 0))

async function save() {
  if (!valid.value) return
  const body = { name: name.value.trim(), icon: icon.value, schedule: schedule.value }
  const ok = props.habit
    ? await change('PATCH', `/api/habits/${props.habit.id}`, body, `Saved ${body.name}`)
    : await change('POST', '/api/habits', { clientId: crypto.randomUUID(), ...body }, `Added ${body.name}`)
  if (ok) open.value = false
}
async function remove() {
  asking.value = false
  if (props.habit && await change('DELETE', `/api/habits/${props.habit.id}`, undefined, `Deleted ${props.habit.name}`)) {
    open.value = false
    emit('deleted')
  }
}
</script>

<template>
  <UiDialog v-model:open="open">
    <UiDialogContent class="sm:max-w-[460px]">
      <UiDialogHeader><UiDialogTitle>{{ habit ? 'Edit habit' : 'New habit' }}</UiDialogTitle></UiDialogHeader>
      <form class="hf" @submit.prevent="save">
        <label class="hf-field"><span>Name</span><UiInput v-model="name" maxlength="60" placeholder="Stretch" required /></label>
        <fieldset class="hf-field">
          <legend>Icon</legend>
          <div class="hf-icons">
            <button v-for="i in OWN_HABIT_ICONS" :key="i" type="button" :class="{ on: icon === i }" :aria-pressed="icon === i" :aria-label="i.replace(/_/g, ' ')" @click="icon = i">
              <HabitsHabitIcon :name="i" :size="18" />
            </button>
          </div>
        </fieldset>
        <fieldset class="hf-field">
          <legend>Repeat</legend>
          <div class="hf-radio">
            <label><input v-model="repeat" type="radio" value="daily">Every day</label>
            <label><input v-model="repeat" type="radio" value="weekdays">On these days</label>
            <div v-if="repeat === 'weekdays'" class="hf-days">
              <button v-for="(d, i) in DAYS" :key="d" type="button" :class="{ on: days.includes(i + 1) }" :aria-pressed="days.includes(i + 1)" @click="toggleDay(i + 1)">{{ d }}</button>
            </div>
            <label><input v-model="repeat" type="radio" value="perWeek">Times a week</label>
            <div v-if="repeat === 'perWeek'" class="hf-step">
              <UiButton type="button" variant="outline" size="icon-sm" aria-label="Fewer" :disabled="n <= 1" @click="n--"><Minus /></UiButton>
              <b>{{ n }}</b>
              <UiButton type="button" variant="outline" size="icon-sm" aria-label="More" :disabled="n >= 7" @click="n++"><Plus /></UiButton>
              <span class="muted">times a week</span>
            </div>
          </div>
        </fieldset>
        <UiDialogFooter class="gap-2">
          <UiButton v-if="habit" type="button" variant="ghost" class="hf-del" @click="asking = true"><Trash2 aria-hidden="true" />Delete</UiButton>
          <UiButton type="button" variant="ghost" @click="open = false">Cancel</UiButton>
          <UiButton type="submit" :disabled="!valid || saving">Save</UiButton>
        </UiDialogFooter>
      </form>
    </UiDialogContent>
  </UiDialog>
  <HabitsConfirmDelete :open="asking" :title="`Delete ${habit?.name ?? 'this habit'}?`" text="It leaves your habits, here and in Hearth. Its history stays on the dashboard." @confirm="remove" @cancel="asking = false" />
</template>

<style scoped>
.hf { display: flex; flex-direction: column; gap: 16px; }
.hf-field { display: flex; flex-direction: column; gap: 6px; font-size: 13px; font-weight: 500; border: 0; margin: 0; padding: 0; min-width: 0; }
.hf-field legend { margin-bottom: 6px; }
.hf-icons { display: grid; grid-template-columns: repeat(6, 1fr); gap: 6px; }
.hf-icons button { height: 40px; border: 1px solid var(--line); border-radius: 8px; display: grid; place-items: center; color: var(--soft); background: var(--panel); cursor: pointer; }
.hf-icons button.on { border: 2px solid var(--brand); color: var(--brand); background: color-mix(in srgb, var(--brand) 10%, var(--panel)); }
.hf-radio { display: flex; flex-direction: column; gap: 10px; font-weight: 400; font-size: 13.5px; }
.hf-radio label { display: flex; gap: 9px; align-items: center; cursor: pointer; }
.hf-radio input { accent-color: var(--brand); width: 16px; height: 16px; margin: 0; }
.hf-days { display: flex; gap: 5px; margin-left: 25px; flex-wrap: wrap; }
.hf-days button { height: 32px; min-width: 44px; padding: 0 8px; border-radius: 99px; border: 1px solid var(--line2); background: var(--panel); font: inherit; font-size: 12.5px; color: var(--soft); cursor: pointer; }
.hf-days button.on { background: color-mix(in srgb, var(--brand) 14%, var(--panel)); border-color: var(--brand); color: var(--text); font-weight: 500; }
.hf-step { display: flex; align-items: center; gap: 10px; margin-left: 25px; }
.hf-step b { min-width: 16px; text-align: center; }
.hf-del { color: var(--bad); margin-right: auto; }
</style>
