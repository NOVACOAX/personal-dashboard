<script setup lang="ts">
import type { PeopleSettings } from '~/utils/people'

// Settings › People (spec §10.3): which edits go back to Google Contacts by default (one switch per field, saved at
// once), the contacts copy's last sync with Sync now, and whether the Immich key can rename people.
const { data, refresh } = await useFetch<PeopleSettings>('/api/settings/people')
const FIELDS = [
  { key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email' }, { key: 'address', label: 'Address' },
  { key: 'birthday', label: 'Birthday' }, { key: 'notes', label: 'Notes' }, { key: 'photo', label: 'Photo' },
  { key: 'name', label: 'Name' },
] as const
const saving = ref('')
async function setDefault(key: string, on: boolean) {
  saving.value = key
  try {
    data.value = await $fetch<PeopleSettings>('/api/settings/people', { method: 'PUT', body: { sendDefaults: { [key]: on } } })
  } catch (e) { notify('error', errorText(e)) } finally { saving.value = '' }
}

const now = ref(new Date())
const contacts = computed(() => (data.value ? contactsStatus(data.value.contacts, now.value) : null))
const syncing = ref(false)
async function syncNow() {
  syncing.value = true
  try {
    const r = await $fetch<{ ok: boolean; error?: string }>('/api/jobs/contacts-sync/run', { method: 'POST' })
    notify(r.ok ? 'ok' : 'error', r.ok ? 'Contacts synced' : `The contacts sync failed: ${r.error ?? 'no reason given'}`)
  } catch (e) {
    const running = (e as { data?: { running?: boolean } } | null)?.data?.running
    notify(running ? 'ok' : 'error', running ? 'Already syncing; it will finish on its own' : errorText(e))
  }
  now.value = new Date()
  await refresh()
  syncing.value = false
}
</script>

<template>
  <section id="people" class="st-section" aria-labelledby="people-h">
    <h2 id="people-h" class="st-section-h">People</h2>
    <p v-if="!data" class="st-help" role="alert">Couldn't load the People settings.</p>
    <template v-else>
      <SettingsPanel id="people-defaults" title="Send edits to Contacts by default" sub="Whether Also update in Contacts starts ticked when you edit that field; each edit can still be changed">
        <ul class="pd-list">
          <li v-for="f in FIELDS" :key="f.key">
            <UiLabel :for="`pd-${f.key}`">{{ f.label }}</UiLabel>
            <UiSwitch
              :id="`pd-${f.key}`" :model-value="data.sendDefaults[f.key] ?? false" :disabled="saving === f.key"
              @update:model-value="v => setDefault(f.key, !!v)"
            />
          </li>
        </ul>
      </SettingsPanel>

      <SettingsPanel id="people-contacts" title="Google Contacts" sub="A copy of your contacts, kept on this server; edits go back only when you ask">
        <div class="st-block">
          <p class="st-result" :class="{ 'st-bad': contacts!.reconnect }" role="status">
            {{ contacts!.text }}
            <template v-if="contacts!.reconnect"> — <NuxtLink to="/settings#google" class="st-link">Connect again under Google Calendar</NuxtLink></template>
          </p>
          <div class="st-form">
            <UiButton type="button" variant="outline" :disabled="syncing || !data.contacts.connected || !data.contacts.permission" @click="syncNow">
              {{ syncing ? 'Syncing…' : 'Sync now' }}
            </UiButton>
          </div>
        </div>
      </SettingsPanel>

      <SettingsPanel id="people-immich" title="Immich" sub="Names you give faces here are written into Immich when you ask">
        <p class="st-result" :class="{ 'st-bad': data.immich.canRename === false }" role="status">{{ immichRenameStatus(data.immich.canRename) }}</p>
      </SettingsPanel>
    </template>
  </section>
</template>

<style scoped>
.pd-list { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 32px; }
.pd-list li { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 40px; border-bottom: 1px solid var(--line); }
@media (max-width: 859.98px) {
  .pd-list { grid-template-columns: minmax(0, 1fr); }
  .pd-list li { min-height: 48px; }
}
</style>
