<script setup lang="ts">
type EventRow = { id: number; source: string; kind: string; startAt: string; endAt: string | null; data: Record<string, unknown> }

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(new Date())
const day = ref(today)
const hidden = ref<string[]>([])

const range = computed(() => ({
  from: new Date(`${day.value}T00:00:00+03:00`).toISOString(),
  to: new Date(new Date(`${day.value}T00:00:00+03:00`).getTime() + 86_400_000).toISOString(),
}))
const { data: events, refresh, pending } = await useFetch<EventRow[]>('/api/events', { query: range, default: () => [] })

const sources = computed(() => [...new Set(events.value.map(e => e.source))].sort())
const visible = computed(() => events.value.filter(e => !hidden.value.includes(e.source)))
const byHour = computed(() => {
  const groups = new Map<string, EventRow[]>()
  for (const e of visible.value) {
    const h = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', hour: '2-digit' }).format(new Date(e.startAt))
    groups.set(h, [...(groups.get(h) ?? []), e])
  }
  return [...groups.entries()]
})

const time = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
const minutes = (e: EventRow) => e.endAt ? Math.round((Date.parse(e.endAt) - Date.parse(e.startAt)) / 60000) : null
function summary(e: EventRow) {
  const d = e.data
  if (e.source === 'spotify') {
    const artists = (d.artists as { name: string }[] | undefined)?.map(a => a.name).join(', ')
    return `${d.name}${artists ? ` — ${artists}` : ''} (${d.origin})`
  }
  return String(d.project ?? d.name ?? '')
}
function toggle(s: string) {
  hidden.value = hidden.value.includes(s) ? hidden.value.filter(x => x !== s) : [...hidden.value, s]
}
</script>

<template>
  <main class="legacy">
    <section>
      <div class="row">
        <UiInput v-model="day" type="date" />
        <UiButton type="button" variant="outline" @click="refresh()">Refresh</UiButton>
        <span class="muted">{{ visible.length }} events{{ pending ? ' · loading…' : '' }}</span>
      </div>
      <div class="row">
        <label v-for="s in sources" :key="s"><UiCheckbox :model-value="!hidden.includes(s)" @update:model-value="toggle(s)" /> {{ s }}</label>
      </div>
    </section>
    <section v-for="[hour, rows] in byHour" :key="hour">
      <h2>{{ hour }}:00</h2>
      <div class="scroll">
        <UiTable>
          <UiTableRow v-for="e in rows" :key="e.id">
            <UiTableCell class="muted" style="width: 60px">{{ time(e.startAt) }}</UiTableCell>
            <UiTableCell style="width: 90px">{{ e.source }}</UiTableCell>
            <UiTableCell>{{ summary(e) }}</UiTableCell>
            <UiTableCell class="muted" style="width: 70px">{{ minutes(e) !== null ? `${minutes(e)} min` : '' }}</UiTableCell>
          </UiTableRow>
        </UiTable>
      </div>
    </section>
    <p v-if="!visible.length && !pending" class="muted">Nothing recorded on this day.</p>
  </main>
</template>
