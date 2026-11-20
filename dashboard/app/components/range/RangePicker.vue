<script setup lang="ts">
import type { DateValue } from '@internationalized/date'
import type { PickedRange } from '~/utils/range'
import { parseDate } from '@internationalized/date'
import { CalendarRange, ChevronDown } from 'lucide-vue-next'
import { clampRange, RANGE_MAX_DAYS, rangeDates, rangeLabel, sameRange } from '~/utils/range'
import { PAGE_RANGES } from '~/utils/pageRange'

// The page's date range: presets (Today, 7 days, 30 days, This year) apply at once; the calendar picks a custom
// range (or one day) and applies on Apply. Future days can't be picked and a range spans at most 400 days.
// `extras` adds page-specific choices after the presets (Places: "All").
const props = defineProps<{ modelValue: PickedRange; extras?: { label: string; range: PickedRange }[] }>()
const emit = defineEmits<{ 'update:modelValue': [range: PickedRange] }>()

const open = ref(false)
const narrow = useNarrow()
const today = computed(() => todayLocal())

type Draft = { start: DateValue | undefined; end: DateValue | undefined }
const draft = ref<Draft>({ start: undefined, end: undefined })
const placeholder = ref<DateValue>(parseDate(today.value))
watch(open, (isOpen) => {
  if (!isOpen) return
  const d = rangeDates(props.modelValue, today.value)
  draft.value = { start: parseDate(d.from), end: parseDate(d.to) }
  // Two months side by side end on the range's last month, so the right-hand one is never all future days.
  placeholder.value = parseDate(d.to).subtract({ months: narrow.value ? 0 : 1 }).set({ day: 1 })
})

const activeExtra = computed(() => props.extras?.find(e => sameRange(e.range, props.modelValue)) ?? null)
const label = computed(() => activeExtra.value?.label ?? rangeLabel(props.modelValue, today.value))
const presetValue = computed(() => ('preset' in props.modelValue && !activeExtra.value ? props.modelValue.preset : ''))

function choose(r: PickedRange) {
  emit('update:modelValue', r)
  open.value = false
}
function choosePreset(v: unknown) {
  const p = PAGE_RANGES.find(x => x.id === v)
  if (p) choose({ preset: p.id })
}

// A first click picks the start; Apply with no end shows that one day.
const draftRange = computed(() => {
  const { start, end } = draft.value
  if (!start) return null
  return clampRange(start.toString(), (end ?? start).toString(), today.value)
})
const draftLabel = computed(() => (draftRange.value ? rangeLabel(draftRange.value, today.value) : 'Pick a start day'))
function apply() {
  if (draftRange.value) choose(draftRange.value)
}
const maxValue = computed(() => parseDate(today.value))
// On phones the popover keeps clear of the bottom tab bar (76px + the home indicator).
const collisionPadding = computed(() => (narrow.value ? { top: 8, right: 8, left: 8, bottom: 92 } : 8))
</script>

<template>
  <UiPopover v-model:open="open">
    <UiPopoverTrigger as-child>
      <UiButton variant="outline" class="range-trigger" :aria-label="`Date range: ${label}`">
        <CalendarRange class="text-muted-foreground" aria-hidden="true" />
        <span>{{ label }}</span>
        <ChevronDown class="text-muted-foreground" aria-hidden="true" />
      </UiButton>
    </UiPopoverTrigger>
    <UiPopoverContent align="end" :collision-padding="collisionPadding" class="range-pop w-auto max-w-[calc(100vw-16px)] max-h-(--reka-popover-content-available-height) overflow-y-auto p-0">
      <div class="flex flex-wrap gap-2 border-b p-3">
        <UiToggleGroup type="single" variant="outline" :model-value="presetValue" class="flex-wrap" aria-label="Presets" @update:model-value="choosePreset">
          <UiToggleGroupItem v-for="p in PAGE_RANGES" :key="p.id" :value="p.id" class="range-chip px-3">{{ p.label }}</UiToggleGroupItem>
        </UiToggleGroup>
        <UiButton v-for="e in extras" :key="e.label" variant="outline" class="range-chip data-[state=on]:bg-accent data-[state=on]:text-accent-foreground" :aria-pressed="activeExtra === e" :data-state="activeExtra === e ? 'on' : 'off'" @click="choose(e.range)">
          {{ e.label }}
        </UiButton>
      </div>
      <UiRangeCalendar
        v-model="draft"
        v-model:placeholder="placeholder"
        :number-of-months="narrow ? 1 : 2"
        :max-value="maxValue"
        :maximum-days="RANGE_MAX_DAYS"
        :week-starts-on="1"
        locale="en-GB"
        calendar-label="Pick a date range"
      />
      <div class="flex flex-wrap items-center justify-end gap-2 border-t p-3">
        <span class="mr-auto text-sm text-muted-foreground">{{ draftLabel }} <span class="range-hint text-xs">· up to {{ RANGE_MAX_DAYS }} days</span></span>
        <UiButton variant="ghost" @click="open = false">Cancel</UiButton>
        <UiButton :disabled="!draftRange" @click="apply">Apply</UiButton>
      </div>
    </UiPopoverContent>
  </UiPopover>
</template>

<style>
/* Not scoped: the popover is teleported to <body>. Class names are the picker's own. */
.range-trigger { font-weight: 500; }
/* phones: 44px touch targets for the chips, buttons and days */
@media (max-width: 859.98px) {
  .range-trigger, .range-chip, .range-pop button { min-height: 44px; }
  .range-pop .range-chip { padding-inline: 10px; }
  .range-pop .range-hint { display: none; }
  .range-pop [data-slot='range-calendar-trigger'] { width: 44px; height: 44px; }
}
</style>
