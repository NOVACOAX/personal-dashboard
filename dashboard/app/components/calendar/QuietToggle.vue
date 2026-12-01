<script setup lang="ts">
import { BellOff, BellRing } from 'lucide-vue-next'
import type { QuietState } from '~/utils/reminders'

// "Quiet during this" on one calendar event (stage 3 reminders). Off by default: reminders are sent during events.
// On a repeating event, turning it on asks whether for this event or the whole series. Only events that count for
// reminders (timed, own calendar, accepted) get the toggle at all.
const props = defineProps<{ ev: QuietState; title: string; compact?: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const busy = ref(false)

async function set(quiet: boolean, scope: 'event' | 'series') {
  busy.value = true
  try {
    await $fetch('/api/calendar/quiet', { method: 'PUT', body: { externalId: props.ev.externalId, scope, quiet } })
    emit('changed')
  } catch (e) { notify('error', errorText(e)) } finally { busy.value = false }
}
const label = computed(() => (props.ev.quiet
  ? `Reminders quiet during ${props.title}${props.ev.quietScope === 'series' ? ' (every event in the series)' : ''}. Turn off`
  : `Quiet during ${props.title}`))
</script>

<template>
  <template v-if="ev.counts">
    <UiButton
      v-if="ev.quiet" type="button" variant="ghost" :size="compact ? 'icon' : 'sm'" :disabled="busy" :aria-label="label" :title="label"
      class="qt qt-on" @click="set(false, ev.quietScope ?? 'event')"
    >
      <BellOff class="size-4" aria-hidden="true" /><span v-if="!compact">Quiet during this{{ ev.quietScope === 'series' ? ' (series)' : '' }}</span>
    </UiButton>
    <UiDropdownMenu v-else-if="ev.seriesId">
      <UiDropdownMenuTrigger as-child>
        <UiButton type="button" variant="ghost" :size="compact ? 'icon' : 'sm'" :disabled="busy" :aria-label="label" :title="label" class="qt">
          <BellRing class="size-4" aria-hidden="true" /><span v-if="!compact">Quiet during this</span>
        </UiButton>
      </UiDropdownMenuTrigger>
      <UiDropdownMenuContent align="end">
        <UiDropdownMenuItem @select="set(true, 'event')">This event</UiDropdownMenuItem>
        <UiDropdownMenuItem @select="set(true, 'series')">Every event in the series</UiDropdownMenuItem>
      </UiDropdownMenuContent>
    </UiDropdownMenu>
    <UiButton
      v-else type="button" variant="ghost" :size="compact ? 'icon' : 'sm'" :disabled="busy" :aria-label="label" :title="label"
      class="qt" @click="set(true, 'event')"
    >
      <BellRing class="size-4" aria-hidden="true" /><span v-if="!compact">Quiet during this</span>
    </UiButton>
  </template>
</template>

<style scoped>
.qt { color: var(--text-muted); gap: 6px; }
.qt-on { color: var(--c-cal); }
</style>
