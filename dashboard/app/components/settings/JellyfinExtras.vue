<script setup lang="ts">
/** Pick the user's Jellyfin account (the server is shared) and install Playback Reporting. */
const props = defineProps<{ baseUrl: string | null; userId: string | null; reportingSince: string | null }>()
const emit = defineEmits<{ changed: [] }>()

const { data: users } = await useFetch<{ id: string; name: string }[]>('/api/sources/jellyfin/users', { default: () => [] })
const chosen = ref(props.userId ?? '')
const confirmInstall = ref(false)
const installing = ref(false)

async function saveUser() {
  // Re-saving needs the key again server-side, so only the user is patched through a dedicated call.
  try {
    await $fetch('/api/sources/jellyfin/user', { method: 'PUT', body: { userId: chosen.value } })
    notify('ok', 'Jellyfin account saved')
    emit('changed')
  } catch (e) { notify('error', errorText(e)) }
}

async function install() {
  installing.value = true
  try {
    const r = await $fetch<{ result: string }>('/api/sources/jellyfin/install-reporting', { method: 'POST' })
    notify('ok', r.result === 'present' ? 'Playback Reporting is already installed' : 'Playback Reporting installed; Jellyfin is restarting (about 30 seconds)')
    confirmInstall.value = false
    emit('changed')
  } catch (e) { notify('error', errorText(e)) } finally { installing.value = false }
}
</script>

<template>
  <div class="st-block">
    <form class="st-form" @submit.prevent="saveUser">
      <div class="st-field">
        <UiLabel for="jellyfin-user">Your Jellyfin account</UiLabel>
        <UiNativeSelect id="jellyfin-user" v-model="chosen" class="w-full">
          <UiNativeSelectOption value="" disabled>Choose…</UiNativeSelectOption>
          <UiNativeSelectOption v-for="u in users" :key="u.id" :value="u.id">{{ u.name }}</UiNativeSelectOption>
        </UiNativeSelect>
      </div>
      <UiButton type="submit" variant="outline" :disabled="!chosen || chosen === userId">Use this account</UiButton>
    </form>
    <p class="st-help">Only this account's watching is recorded; anyone else you share Jellyfin with is left out.</p>
    <p v-if="reportingSince" class="st-help">Watch time is recorded since {{ new Date(reportingSince).toLocaleDateString('en-GB') }} (Playback Reporting).</p>
    <div v-else class="st-form">
      <template v-if="!confirmInstall">
        <UiButton type="button" variant="outline" @click="confirmInstall = true">Install Playback Reporting…</UiButton>
        <span class="st-help">Needed to record how long you watch.</span>
      </template>
      <template v-else>
        <span class="st-help">This restarts Jellyfin once (about 30 s), stopping anything that's playing.</span>
        <UiButton type="button" :disabled="installing" @click="install">{{ installing ? 'Installing…' : 'Install and restart' }}</UiButton>
        <UiButton type="button" variant="ghost" @click="confirmInstall = false">Cancel</UiButton>
      </template>
    </div>
  </div>
</template>
