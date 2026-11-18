<script setup lang="ts">
/** Pick the user's Jellyfin account (the server is shared) and install Playback Reporting. */
const props = defineProps<{ baseUrl: string | null; userId: string | null; reportingSince: string | null }>()
const emit = defineEmits<{ message: [text: string]; changed: [] }>()

const { data: users } = await useFetch<{ id: string; name: string }[]>('/api/sources/jellyfin/users', { default: () => [] })
const chosen = ref(props.userId ?? '')
const confirmInstall = ref(false)
const installing = ref(false)
const errorOf = (e: unknown) => (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? String(e)

async function saveUser() {
  // Re-saving needs the key again server-side, so only the user is patched through a dedicated call.
  try {
    await $fetch('/api/sources/jellyfin/user', { method: 'PUT', body: { userId: chosen.value } })
    emit('message', 'Jellyfin account saved')
    emit('changed')
  } catch (e) { emit('message', errorOf(e)) }
}

async function install() {
  installing.value = true
  try {
    const r = await $fetch<{ result: string }>('/api/sources/jellyfin/install-reporting', { method: 'POST' })
    emit('message', r.result === 'present' ? 'Playback Reporting is already installed' : 'Playback Reporting installed; Jellyfin is restarting (about 30 seconds)')
    confirmInstall.value = false
    emit('changed')
  } catch (e) { emit('message', errorOf(e)) } finally { installing.value = false }
}
</script>

<template>
  <div>
    <div class="row">
      <label>Your Jellyfin account
        <select v-model="chosen">
          <option value="" disabled>Choose…</option>
          <option v-for="u in users" :key="u.id" :value="u.id">{{ u.name }}</option>
        </select>
      </label>
      <button type="button" :disabled="!chosen || chosen === userId" @click="saveUser">Use this account</button>
    </div>
    <p class="muted">Only this account's watching is recorded; anyone else you share Jellyfin with is left out.</p>
    <p v-if="reportingSince" class="muted">Watch time is recorded since {{ new Date(reportingSince).toLocaleDateString('en-GB') }} (Playback Reporting).</p>
    <div v-else class="row">
      <template v-if="!confirmInstall">
        <button type="button" class="ghost" @click="confirmInstall = true">Install Playback Reporting…</button>
        <span class="muted">Needed to record how long you watch.</span>
      </template>
      <template v-else>
        <span>This restarts Jellyfin once (about 30 s), stopping anything that's playing.</span>
        <button type="button" :disabled="installing" @click="install">{{ installing ? 'Installing…' : 'Install and restart' }}</button>
        <button type="button" class="ghost" @click="confirmInstall = false">Cancel</button>
      </template>
    </div>
  </div>
</template>
