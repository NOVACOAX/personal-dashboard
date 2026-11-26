<script setup lang="ts">
import { Info, Link2 } from 'lucide-vue-next'
import type { HabitCard } from '~~/shared/types/habits'

// Change a built-in habit's goal. It counts from today: earlier days keep theirs. Water also sets the glass size;
// Doom-scrolling's limit is the Screen time page's doom limit (one number on the dashboard).
const props = defineProps<{ habit: HabitCard; glassMl: number; date: string }>()
const open = defineModel<boolean>('open', { required: true })
const { change, saving } = useHabits()
const target = ref<number | null>(null)
const glass = ref<number | null>(null)
watch(open, (v) => { if (v) { target.value = Math.round(props.habit.goal.target); glass.value = props.glassMl } }, { immediate: true })

const FIELDS = {
  water: { title: 'Water goal', label: 'Every day', unit: 'ml', min: 100, max: 10_000 },
  steps: { title: 'Steps goal', label: 'Every day', unit: 'steps', min: 100, max: 100_000 },
  reading: { title: 'Reading goal', label: 'Every day', unit: 'min', min: 1, max: 600 },
  doom: { title: 'Doom-scrolling limit', label: 'At most, each day', unit: 'min', min: 1, max: 1440 },
} satisfies Partial<Record<HabitCard['kind'], { title: string; label: string; unit: string; min: number; max: number }>>
const f = computed(() => FIELDS[props.habit.kind as keyof typeof FIELDS])
const glasses = computed(() => (target.value && glass.value ? Math.round(target.value / glass.value) : null))
const valid = computed(() => {
  const t = target.value
  if (!f.value || !t || !Number.isFinite(t) || t < f.value.min || t > f.value.max) return false
  return props.habit.kind !== 'water' || (Number.isInteger(glass.value) && glass.value! >= 50 && glass.value! <= 2000)
})
async function save() {
  if (!valid.value) return
  const body = { target: target.value, fromDate: props.date, ...(props.habit.kind === 'water' ? { glassMl: glass.value } : {}) }
  if (await change('PUT', `/api/habits/${props.habit.id}/goal`, body, `${props.habit.name} goal saved`)) open.value = false
}
</script>

<template>
  <UiDialog v-model:open="open">
    <UiDialogContent v-if="f" class="sm:max-w-[420px]">
      <UiDialogHeader><UiDialogTitle>{{ f.title }}</UiDialogTitle></UiDialogHeader>
      <form class="gf" @submit.prevent="save">
        <label class="gf-field"><span>{{ f.label }}</span>
          <span class="gf-inline"><UiInput v-model.number="target" type="number" :min="f.min" :max="f.max" class="w-32" required /><span class="muted">{{ f.unit }}</span>
            <span v-if="habit.kind === 'water' && glasses" class="muted">= {{ glasses }} {{ glasses === 1 ? 'glass' : 'glasses' }}</span></span>
        </label>
        <label v-if="habit.kind === 'water'" class="gf-field"><span>Glass size</span>
          <span class="gf-inline"><UiInput v-model.number="glass" type="number" min="50" max="2000" class="w-32" required /><span class="muted">ml</span></span>
        </label>
        <p v-if="habit.kind === 'doom'" class="gf-note"><Link2 :size="14" aria-hidden="true" />The same number as the doom-scroll limit on the Screen time page: changing one changes both.</p>
        <p class="gf-note"><Info :size="14" aria-hidden="true" />Applies from today. Earlier days keep their goal.</p>
        <UiDialogFooter class="gap-2">
          <UiButton type="button" variant="ghost" @click="open = false">Cancel</UiButton>
          <UiButton type="submit" :disabled="!valid || saving">Save</UiButton>
        </UiDialogFooter>
      </form>
    </UiDialogContent>
  </UiDialog>
</template>

<style scoped>
.gf { display: flex; flex-direction: column; gap: 14px; }
.gf-field { display: flex; flex-direction: column; gap: 6px; font-size: 13px; font-weight: 500; }
.gf-inline { display: flex; align-items: center; gap: 10px; font-weight: 400; flex-wrap: wrap; }
.gf-note { margin: 0; font-size: 12.5px; color: var(--text-muted); display: flex; gap: 6px; align-items: flex-start; }
.gf-note svg { flex: none; margin-top: 2px; }
</style>
