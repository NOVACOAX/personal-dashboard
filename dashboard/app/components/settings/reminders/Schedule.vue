<script setup lang="ts">
import { NIGHT_NAMES, type Nights, sameEveryNight } from '~/utils/reminders'

// Sleep and stop work, one row per night (keyed by the evening's weekday). Bed and stop work after midnight
// belong to that night: "Friday night, bed 01:00" is early Saturday.
const nights = defineModel<Nights>({ required: true })
defineProps<{ errors: Record<string, string> }>()
const DAYS = [1, 2, 3, 4, 5, 6, 7] as const
const FIELDS = [{ key: 'bed', label: 'Bed' }, { key: 'wake', label: 'Wake' }, { key: 'stopWork', label: 'Stop work' }] as const
</script>

<template>
  <div class="st-block">
    <div class="sch-head">
      <p class="st-help">Quiet hours run from bed to wake. A bed or stop-work time after midnight belongs to that night. An early event the next morning moves the night earlier.</p>
      <UiButton type="button" variant="outline" size="sm" @click="nights = sameEveryNight(nights)">Same every night</UiButton>
    </div>
    <div class="sch">
    <UiTable>
      <UiTableHeader>
        <UiTableRow><UiTableHead>Night</UiTableHead><UiTableHead v-for="f in FIELDS" :key="f.key">{{ f.label }}</UiTableHead></UiTableRow>
      </UiTableHeader>
      <UiTableBody>
        <UiTableRow v-for="d in DAYS" :key="d">
          <UiTableHead scope="row" class="sch-night" :aria-label="NIGHT_NAMES[d - 1]">
            <span class="sch-long">{{ NIGHT_NAMES[d - 1] }}</span><span class="sch-short" aria-hidden="true">{{ NIGHT_NAMES[d - 1]!.slice(0, 3) }}</span>
          </UiTableHead>
          <UiTableCell v-for="f in FIELDS" :key="f.key">
            <UiInput
              v-model="nights[d][f.key]" type="time" required class="sch-time"
              :aria-label="`${f.label}, ${NIGHT_NAMES[d - 1]}`" :aria-invalid="!!errors[`nights.${d}.${f.key}`]"
            />
            <span v-if="errors[`nights.${d}.${f.key}`]" class="sch-err" role="alert">{{ errors[`nights.${d}.${f.key}`] }}</span>
          </UiTableCell>
        </UiTableRow>
      </UiTableBody>
    </UiTable>
    </div>
  </div>
</template>

<style scoped>
.sch-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 8px 16px; }
.sch-head .st-help { flex: 1 1 18rem; }
.sch { font-size: 13px; }
.sch-night { font-weight: 500; color: var(--text); }
.sch-time { min-width: 6.5rem; }
.sch-short { display: none; }
.sch-err { display: block; font-size: 12px; color: var(--bad); white-space: normal; }
/* Phone width: "Mon" and tighter cells, so bed, wake and stop work fit without a sideways scroll. */
@media (max-width: 480px) {
  .sch-long { display: none; }
  .sch-short { display: inline; }
  .sch :deep(th), .sch :deep(td) { padding-left: 2px; padding-right: 4px; }
  .sch-time { min-width: 0; width: 5.2rem; padding-left: 8px; padding-right: 4px; }
  /* Tapping the field opens the phone's own time picker; the icon only crowds out the time. */
  .sch-time::-webkit-calendar-picker-indicator { display: none; }
}
</style>
