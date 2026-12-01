<script setup lang="ts">
import { type HistoryReminder, outcomeLabel } from '~/utils/reminders'

// The last 7 days: when, which device, what it said, and what happened to it.
const { data, error } = await useFetch<{ reminders: HistoryReminder[] }>('/api/reminders/history', { query: { days: 7 }, default: () => ({ reminders: [] }) })
const rows = computed(() => data.value?.reminders ?? [])
const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const when = (iso: string) => fmt.format(new Date(iso))
</script>

<template>
  <div class="st-block">
    <p v-if="error" class="st-help st-bad" role="alert">Couldn't load recent reminders.</p>
    <p v-else-if="!rows.length" class="st-help">Nothing sent in the last 7 days.</p>
    <ul v-else class="hs">
      <li v-for="r in rows" :key="r.id" class="hs-row">
        <span class="hs-when">{{ when(r.sentAt) }}</span>
        <span class="hs-text"><b>{{ r.title }}</b> {{ r.message }}<small v-if="r.device">{{ r.device }}</small></span>
        <span :class="['hs-out', `hs-${r.outcome ?? 'sent'}`]">{{ outcomeLabel(r.outcome) }}</span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.hs { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; font-size: 13px; }
.hs-row { display: grid; grid-template-columns: 5.5rem minmax(0, 1fr) auto; gap: 4px 12px; padding: 7px 0; border-top: 1px solid var(--line); align-items: baseline; }
.hs-row:first-child { border-top: 0; }
.hs-when { color: var(--text-muted); white-space: nowrap; }
.hs-text { min-width: 0; overflow-wrap: anywhere; }
.hs-text small { display: block; color: var(--text-muted); font-size: 12px; }
.hs-out { color: var(--text-muted); white-space: nowrap; }
.hs-acted, .hs-cleared { color: var(--good); }
.hs-failed { color: var(--bad); }
</style>
