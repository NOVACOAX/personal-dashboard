<script setup lang="ts">
import type { HabitCard, HabitHistory } from '~~/shared/types/habits'

// One calendar day: the dashboard's value against that day's goal, its status, and what happened.
const props = defineProps<{ habit: HabitCard; history: HabitHistory | null; date: string | null }>()
const emit = defineEmits<{ close: [] }>()
const day = computed(() => props.history?.days.find(d => d.date === props.date))
const lines = computed(() => (props.date ? props.history?.details[props.date] ?? [] : []))
</script>

<template>
  <UiDialog :open="!!date" @update:open="v => { if (!v) emit('close') }">
    <UiDialogContent class="sm:max-w-[420px]">
      <UiDialogHeader>
        <UiDialogTitle>{{ date ? fmtLongDate(date) : '' }}</UiDialogTitle>
        <UiDialogDescription>
          {{ habit.name }} ·
          <template v-if="day">{{ dayValueText(habit.kind, day) }} · <span :style="{ color: day.status === 'met' ? habitColor(habit) : day.status === 'missed' ? 'var(--bad)' : undefined }">{{ STATUS_WORDS[day.status] }}</span></template>
          <template v-else>No data for this day</template>
        </UiDialogDescription>
      </UiDialogHeader>
      <ul v-if="lines.length" class="day-lines">
        <li v-for="(l, i) in lines" :key="i">{{ l }}</li>
      </ul>
      <p v-else class="m-0 text-[13px] text-muted-foreground">Nothing logged this day.</p>
      <UiDialogFooter><UiButton variant="outline" @click="emit('close')">Close</UiButton></UiDialogFooter>
    </UiDialogContent>
  </UiDialog>
</template>

<style scoped>
.day-lines { list-style: none; margin: 0; padding: 0; font-size: 13.5px; max-height: 50vh; overflow-y: auto; }
.day-lines li { padding: 7px 0; border-bottom: 1px solid var(--line); }
.day-lines li:last-child { border-bottom: 0; }
</style>
