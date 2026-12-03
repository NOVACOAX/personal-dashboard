<script setup lang="ts">
import { type DeviceKind, KIND_LABELS, lastTestLine, listeningLine, type RecentReminder, type ReminderDevice, type ReminderSettings, settingsErrors } from '~/utils/reminders'

// Settings › Reminders (stage 3): pause for today, the nights, each reminder's switch and numbers (one Save), the
// devices (topic, kind and Send test), and what was sent in the last 7 days.
const { data: settingsRes, refresh: refreshSettings } = await useFetch<{ settings: ReminderSettings; paused: boolean }>('/api/reminders/settings')
const form = ref<ReminderSettings | null>(settingsRes.value ? structuredClone(toRaw(settingsRes.value.settings)) : null)
watch(() => settingsRes.value?.settings, (v) => { if (v && !form.value) form.value = structuredClone(toRaw(v)) })
const paused = computed(() => settingsRes.value?.paused ?? false)
const errors = ref<Record<string, string>>({})
const saving = ref(false)
const pausing = ref(false)

async function setPaused(v: boolean) {
  pausing.value = true
  try {
    await $fetch('/api/reminders/pause', { method: 'POST', body: { paused: v } })
    await refreshSettings()
  } catch (e) { notify('error', errorText(e)) } finally { pausing.value = false }
}

async function save() {
  if (!form.value) return
  saving.value = true
  errors.value = {}
  try {
    const res = await $fetch<{ settings: ReminderSettings }>('/api/reminders/settings', { method: 'PUT', body: form.value })
    form.value = structuredClone(res.settings)
    await refreshSettings()
    notify('ok', 'Reminders saved')
  } catch (e) {
    const msg = errorText(e)
    errors.value = settingsErrors(msg)
    notify('error', Object.keys(errors.value).length ? 'Some values need fixing' : msg)
  } finally { saving.value = false }
}
type DevicesRes = { devices: ReminderDevice[]; ntfyAddress: string; ready: boolean }
const { data, refresh: refreshDevices } = await useFetch<DevicesRes>('/api/reminders/devices')
const { data: recentRes, refresh: refreshRecent } = await useFetch<{ reminders: RecentReminder[] }>('/api/reminders/recent', {
  default: () => ({ reminders: [] }),
})
const recent = computed(() => recentRes.value?.reminders ?? [])
const busy = ref<number | null>(null)

// After a send, look again every 5 s for a minute, so "Tapped" shows up without a reload.
let poll: ReturnType<typeof setInterval> | undefined
let pollUntil = 0
function follow() {
  pollUntil = Date.now() + 60_000
  if (poll) return
  poll = setInterval(() => {
    if (Date.now() > pollUntil) { clearInterval(poll); poll = undefined; return }
    void refreshRecent()
  }, 5000)
}
onBeforeUnmount(() => clearInterval(poll))

async function makeTopic(d: ReminderDevice) {
  busy.value = d.deviceTokenId
  try {
    await $fetch(`/api/reminders/devices/${d.deviceTokenId}/topic`, { method: 'POST' })
    await refreshDevices()
  } catch (e) { notify('error', errorText(e)) } finally { busy.value = null }
}

async function setKind(d: ReminderDevice, value: string) {
  const kind = (value || null) as DeviceKind | null
  busy.value = d.deviceTokenId
  try {
    await $fetch(`/api/reminders/devices/${d.deviceTokenId}/kind`, { method: 'PUT', body: { kind } })
    await refreshDevices()
  } catch (e) { notify('error', errorText(e)) } finally { busy.value = null }
}

async function sendTest(d: ReminderDevice) {
  busy.value = d.deviceTokenId
  try {
    await $fetch('/api/reminders/test', { method: 'POST', body: { deviceTokenId: d.deviceTokenId } })
    notify('ok', `Test sent to ${d.name}`)
  } catch (e) { notify('error', errorText(e)) } finally {
    busy.value = null
    await refreshRecent()
    follow()
  }
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    notify('ok', 'Copied')
  } catch { notify('error', "Couldn't copy. Select the topic and copy it instead.") }
}
</script>

<template>
  <section id="reminders" class="st-section" aria-labelledby="reminders-h">
    <h2 id="reminders-h" class="st-section-h">Reminders</h2>
    <SettingsPanel id="reminder-pause" title="Pause all for today" sub="No reminder is sent until tomorrow">
      <div class="rm-pause">
        <UiSwitch id="rm-paused" :model-value="paused" :disabled="pausing || !settingsRes" @update:model-value="v => setPaused(!!v)" />
        <label for="rm-paused">{{ paused ? 'Paused until tomorrow' : 'Reminders are on' }}</label>
      </div>
    </SettingsPanel>

    <p v-if="!form" class="st-help st-bad" role="alert">Couldn't load the reminder settings. Try refreshing the page.</p>
    <form v-else class="rm-form" novalidate @submit.prevent="save">
      <SettingsPanel id="reminder-nights" title="Sleep and stop work" sub="For each night of the week">
        <SettingsRemindersSchedule v-model="form.nights" :errors="errors" />
      </SettingsPanel>
      <SettingsPanel id="reminder-rules" title="Reminders" sub="Each one goes to the one device you're using">
        <SettingsRemindersRules v-model="form" :errors="errors" />
        <div><UiButton type="submit" :disabled="saving">{{ saving ? 'Saving…' : 'Save' }}</UiButton></div>
      </SettingsPanel>
    </form>

    <SettingsPanel id="reminder-delivery" title="Devices" sub="Reminders reach your phones through ntfy and the Mac through Hearth">
      <p v-if="!data" class="st-help st-bad" role="alert">Couldn't load the devices. Try refreshing the page.</p>
      <p v-else-if="!data.ready" class="st-help st-bad" role="alert">Reminders aren't set up on the server.</p>
      <template v-else>
        <div class="st-block">
          <p class="st-help"><b>Set up a phone</b></p>
          <ol class="st-steps">
            <li>Install the ntfy app.</li>
            <li>In its settings, add the server <code>{{ data.ntfyAddress }}</code> with your ntfy user and password.</li>
            <li>Subscribe to that phone's topic below, on that server.</li>
            <li>Keep Tailscale on.</li>
          </ol>
        </div>
        <p v-if="!data.devices.length" class="st-help">No devices yet. Make a device token in Account › Device tokens first.</p>
        <ul v-else class="rm-list">
          <li v-for="d in data.devices" :key="d.deviceTokenId" class="rm-row">
            <div class="rm-main">
              <b class="rm-name">{{ d.name }}</b>
              <span v-if="d.topic" class="rm-topic">
                <code>{{ d.topic }}</code>
                <UiButton type="button" variant="ghost" size="sm" class="text-muted-foreground" :aria-label="`Copy ${d.name}'s topic`" @click="copy(d.topic)">Copy</UiButton>
              </span>
              <span v-else class="rm-meta">No topic yet</span>
              <span
                v-if="lastTestLine(recent, d.deviceTokenId)" role="status"
                :class="['rm-meta', `rm-${lastTestLine(recent, d.deviceTokenId)!.tone}`]"
              >{{ lastTestLine(recent, d.deviceTokenId)!.text }}</span>
              <span
                v-if="listeningLine(d, new Date())"
                :class="['rm-meta', `rm-${listeningLine(d, new Date())!.tone}`]"
              >{{ listeningLine(d, new Date())!.text }}</span>
            </div>
            <div class="rm-actions">
            <UiNativeSelect
              :id="`rm-kind-${d.deviceTokenId}`" :model-value="d.kind ?? ''" :aria-label="`What ${d.name} is`"
              :disabled="busy === d.deviceTokenId" class="rm-kind" @update:model-value="v => setKind(d, String(v ?? ''))"
            >
              <UiNativeSelectOption value="">Not set</UiNativeSelectOption>
              <UiNativeSelectOption v-for="(label, k) in KIND_LABELS" :key="k" :value="k">{{ label }}</UiNativeSelectOption>
            </UiNativeSelect>
            <UiButton
              v-if="d.topic" type="button" variant="outline" size="sm" :disabled="busy === d.deviceTokenId" @click="sendTest(d)"
            >{{ busy === d.deviceTokenId ? 'Sending…' : 'Send test' }}</UiButton>
            <UiButton v-else type="button" variant="outline" size="sm" :disabled="busy === d.deviceTokenId" @click="makeTopic(d)">Make topic</UiButton>
            </div>
          </li>
        </ul>
        <p v-if="data.devices.length" class="st-help">Reminders go only to devices with a kind and a topic.</p>
      </template>
    </SettingsPanel>

    <SettingsPanel id="reminder-history" title="Recent reminders" sub="The last 7 days">
      <SettingsRemindersHistory />
    </SettingsPanel>
  </section>
</template>

<style scoped>
.rm-form { display: flex; flex-direction: column; gap: var(--gap); min-width: 0; }
.rm-pause { display: flex; align-items: center; gap: 10px; font-size: 14px; }
.rm-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.rm-row { display: flex; align-items: center; justify-content: space-between; gap: 8px 16px; padding: 10px 0; border-top: 1px solid var(--line); }
.rm-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.rm-name { overflow-wrap: anywhere; }
.rm-topic { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; min-width: 0; }
.rm-topic code { font-size: 12.5px; overflow-wrap: anywhere; user-select: all; }
.rm-meta { font-size: 13px; color: var(--text-muted); }
.rm-good { color: var(--good); }
.rm-bad { color: var(--bad); }
.rm-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
.rm-kind { width: auto; min-width: 7.5rem; }
</style>
