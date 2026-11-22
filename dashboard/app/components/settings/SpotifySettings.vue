<script setup lang="ts">
defineProps<{ clientId: string | null; lastLiveAt: string | null; origin: string }>()
const emit = defineEmits<{ changed: [] }>()
const form = reactive({ clientId: '', clientSecret: '' })
async function save() {
  try {
    await $fetch('/api/sources/spotify/config', { method: 'PUT', body: form })
    form.clientSecret = ''
    notify('ok', 'Spotify app saved')
    emit('changed')
  } catch (e) { notify('error', errorText(e)) }
}
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Nairobi' }) : 'never')
</script>

<template>
  <div class="st-block">
    <p class="st-help">Last live check {{ when(lastLiveAt) }}.</p>
    <form class="st-form" @submit.prevent="save">
      <div class="st-field">
        <UiLabel for="spotify-client-id">Client ID</UiLabel>
        <UiInput id="spotify-client-id" v-model="form.clientId" :placeholder="clientId ?? 'Client ID'" autocomplete="off" />
      </div>
      <div class="st-field">
        <UiLabel for="spotify-client-secret">Client secret</UiLabel>
        <UiInput id="spotify-client-secret" v-model="form.clientSecret" type="password" placeholder="Client secret" autocomplete="off" />
      </div>
      <UiButton type="submit">Save app</UiButton>
    </form>
    <p class="st-help">The Spotify app's redirect URI must be <code>http://127.0.0.1:8888/callback</code>. Then sign in (or reconnect) from the Mac, in <code>personal-dashboard/dashboard</code>:</p>
    <code class="st-cmd">DASHBOARD_URL={{ origin }} DASHBOARD_TOKEN=$(cat ~/.config/personal-dashboard/device-token) pnpm tsx scripts/oauth-loopback.ts spotify</code>
  </div>
</template>
