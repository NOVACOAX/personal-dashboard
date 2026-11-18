<script setup lang="ts">
defineProps<{ status: string; clientId: string | null; origin: string }>()
const emit = defineEmits<{ message: [text: string]; changed: [] }>()
const form = reactive({ clientId: '', clientSecret: '' })
const errorOf = (e: unknown) => (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? String(e)

async function save() {
  try {
    await $fetch('/api/sources/google/config', { method: 'PUT', body: form })
    form.clientSecret = ''
    emit('message', 'Google app saved; now run the command below on the Mac')
    emit('changed')
  } catch (e) { emit('message', errorOf(e)) }
}
</script>

<template>
  <section>
    <h2>Google Calendar</h2>
    <p>Status: <strong :class="{ good: status === 'connected', bad: status === 'reconnect-needed' }">{{ status }}</strong></p>
    <details class="muted">
      <summary>How to create the Google app (once)</summary>
      <ol>
        <li>console.cloud.google.com → new project "Personal Dashboard".</li>
        <li>APIs &amp; Services → Library → enable <strong>Google Calendar API</strong>.</li>
        <li>OAuth consent screen → External → add yourself as a user → <strong>Publish app</strong> ("In production"), so the sign-in doesn't expire after 7 days. Google will warn that it's unverified; that's fine for your own use.</li>
        <li>Credentials → Create credentials → OAuth client ID → <strong>Desktop app</strong>. Copy the client ID and secret here.</li>
      </ol>
    </details>
    <form class="row" @submit.prevent="save">
      <input v-model="form.clientId" :placeholder="clientId ?? 'Client ID'" autocomplete="off" required style="min-width: 260px">
      <input v-model="form.clientSecret" type="password" placeholder="Client secret" autocomplete="off" required>
      <button type="submit">Save app</button>
    </form>
    <p class="muted">Then on the Mac, from <code>personal-dashboard/dashboard</code>:</p>
    <p><code>DASHBOARD_URL={{ origin }} DASHBOARD_TOKEN=$(cat ~/.config/personal-dashboard/device-token) pnpm tsx scripts/oauth-loopback.ts google</code></p>
  </section>
</template>
