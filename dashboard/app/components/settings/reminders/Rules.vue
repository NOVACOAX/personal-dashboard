<script setup lang="ts">
import type { ReminderSettings } from '~/utils/reminders'

// One row per reminder: its switch and its numbers. Saved with the schedule by the section's Save button.
const s = defineModel<ReminderSettings>({ required: true })
defineProps<{ errors: Record<string, string> }>()
type NumField = { path: string; label: string; unit: string; get: () => number; set: (v: number) => void }
type Row = { key: string; title: string; on?: { get: () => boolean; set: (v: boolean) => void }; nums: NumField[]; time?: { path: string; label: string; get: () => string; set: (v: string) => void }; note?: string }

const num = (path: string, label: string, unit: string, obj: () => Record<string, unknown>, k: string): NumField =>
  ({ path, label, unit, get: () => obj()[k] as number, set: (v) => { obj()[k] = v } })
const sw = (obj: () => { on: boolean }) => ({ get: () => obj().on, set: (v: boolean) => { obj().on = v } })

const rows = computed<Row[]>(() => [
  { key: 'water', title: 'Water', on: sw(() => s.value.water), nums: [
    num('water.gapMin', 'After no glass for', 'min', () => s.value.water, 'gapMin'), num('water.snoozeMin', 'Snooze', 'min', () => s.value.water, 'snoozeMin')] },
  { key: 'walk', title: 'Walk', on: sw(() => s.value.walk), nums: [
    num('walk.sittingMin', 'After sitting', 'min', () => s.value.walk, 'sittingMin'), num('walk.snoozeMin', 'Snooze', 'min', () => s.value.walk, 'snoozeMin')] },
  { key: 'doom', title: 'Doom-scrolling', on: sw(() => s.value.doom), nums: [num('doom.warnMin', 'Warn at', 'min', () => s.value.doom, 'warnMin')],
    note: 'A second one comes at your limit, which is the Doom-scrolling habit\'s goal.' },
  { key: 'reading', title: 'Reading', on: sw(() => s.value.reading), nums: [],
    time: { path: 'reading.at', label: 'From', get: () => s.value.reading.at, set: (v) => { s.value.reading.at = v } },
    note: 'Only when the Reading habit isn\'t met yet and you aren\'t reading.' },
  { key: 'stopWork', title: 'Stop work', on: sw(() => s.value.stopWork), nums: [], note: 'At the stop-work time above, if you\'re still coding.' },
  { key: 'sleep', title: 'Sleep', on: sw(() => s.value.sleep), nums: [
    num('sleep.windDownMin', 'Wind down before bed', 'min', () => s.value.sleep, 'windDownMin'), num('sleep.afterBedMin', 'Check after bed', 'min', () => s.value.sleep, 'afterBedMin')] },
  { key: 'eyeBreaks', title: 'Eye breaks', on: sw(() => s.value.eyeBreaks), nums: [
    num('eyeBreaks.everyMin', 'Every', 'min', () => s.value.eyeBreaks, 'everyMin'), num('eyeBreaks.resetAwayMin', 'Reset after away', 'min', () => s.value.eyeBreaks, 'resetAwayMin')],
    note: 'Runs on the Mac with Hearth.' },
  { key: 'early', title: 'Early start', nums: [num('earlyStartLeadMin', 'Wake before the first event', 'min', () => s.value as unknown as Record<string, unknown>, 'earlyStartLeadMin')],
    note: 'When the next morning\'s first event needs an earlier wake, the night moves earlier too.' },
])
</script>

<template>
  <ul class="rl">
    <li v-for="r in rows" :key="r.key" class="rl-row">
      <div class="rl-head">
        <UiSwitch
          v-if="r.on" :id="`rm-on-${r.key}`" :model-value="r.on.get()" :aria-label="`${r.title} reminders`" @update:model-value="v => r.on!.set(!!v)"
        />
        <b>{{ r.title }}</b>
      </div>
      <div class="rl-fields">
        <label v-for="f in r.nums" :key="f.path" class="rl-field">
          <span>{{ f.label }}</span>
          <span class="rl-input">
            <UiInput
              type="number" inputmode="numeric" :model-value="f.get()" class="rl-num" :aria-invalid="!!errors[f.path]"
              @update:model-value="v => f.set(Number(v))"
            /><span class="rl-unit">{{ f.unit }}</span>
          </span>
          <span v-if="errors[f.path]" class="rl-err" role="alert">{{ errors[f.path] }}</span>
        </label>
        <label v-if="r.time" class="rl-field">
          <span>{{ r.time.label }}</span>
          <UiInput type="time" required :model-value="r.time.get()" class="rl-tm" :aria-invalid="!!errors[r.time.path]" @update:model-value="v => r.time!.set(String(v))" />
          <span v-if="errors[r.time.path]" class="rl-err" role="alert">{{ errors[r.time.path] }}</span>
        </label>
      </div>
      <p v-if="r.note" class="st-help">{{ r.note }}</p>
    </li>
  </ul>
</template>

<style scoped>
.rl { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.rl-row { display: flex; flex-direction: column; gap: 8px; padding: 12px 0; border-top: 1px solid var(--line); }
.rl-row:first-child { border-top: 0; padding-top: 0; }
.rl-head { display: flex; align-items: center; gap: 10px; }
.rl-fields { display: flex; flex-wrap: wrap; gap: 8px 16px; }
.rl-fields:empty { display: none; }
.rl-field { display: flex; flex-direction: column; gap: 4px; font-size: 13px; color: var(--text-muted); }
.rl-input { display: flex; align-items: center; gap: 6px; }
.rl-num { width: 5.5rem; }
.rl-tm { width: 7.5rem; }
.rl-unit { font-size: 13px; }
.rl-err { font-size: 12px; color: var(--bad); }
</style>
