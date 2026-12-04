<script setup lang="ts">
defineProps<{ clientId: string | null; origin: string }>()
const emit = defineEmits<{ changed: [] }>()
const form = reactive({ clientId: '', clientSecret: '' })

async function save() {
  try {
    await $fetch('/api/sources/google/config', { method: 'PUT', body: form })
    form.clientSecret = ''
    notify('ok', 'Google app saved; now run the command below on the Mac')
    emit('changed')
  } catch (e) { notify('error', errorText(e)) }
}
</script>

<template>
  <div class="st-block">
    <SettingsMore label="How to create the Google app (once)">
      <ol class="st-steps">
        <li>console.cloud.google.com → new project "Personal Dashboard".</li>
        <li>APIs &amp; Services → Library → enable <strong>Google Calendar API</strong> and <strong>Google People API</strong> (for Contacts).</li>
        <li>OAuth consent screen → External → add yourself as a user → <strong>Publish app</strong> ("In production"), so the sign-in doesn't expire after 7 days. Google will warn that it's unverified; that's fine for your own use.</li>
        <li>Credentials → Create credentials → OAuth client ID → <strong>Desktop app</strong>. Copy the client ID and secret here.</li>
      </ol>
    </SettingsMore>
    <form class="st-form" @submit.prevent="save">
      <div class="st-field">
        <UiLabel for="google-client-id">Client ID</UiLabel>
        <UiInput id="google-client-id" v-model="form.clientId" :placeholder="clientId ?? 'Client ID'" autocomplete="off" required />
      </div>
      <div class="st-field">
        <UiLabel for="google-client-secret">Client secret</UiLabel>
        <UiInput id="google-client-secret" v-model="form.clientSecret" type="password" placeholder="Client secret" autocomplete="off" required />
      </div>
      <UiButton type="submit">Save app</UiButton>
    </form>
    <p class="st-help">Then sign in from the Mac, in <code>personal-dashboard/dashboard</code>:</p>
    <code class="st-cmd">DASHBOARD_URL={{ origin }} DASHBOARD_TOKEN=$(cat ~/.config/personal-dashboard/device-token) pnpm tsx scripts/oauth-loopback.ts google</code>
  </div>
</template>
