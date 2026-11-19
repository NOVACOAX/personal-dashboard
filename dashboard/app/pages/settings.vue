<script setup lang="ts">
type Job = { name: string; cron: string; lastRun: { startedAt: string; ok: boolean | null; error: string | null; stats: Record<string, unknown> | null } | null }
type Token = { id: number; name: string; createdAt: string; lastUsedAt: string | null; revokedAt: string | null }
type Pull = { configured: boolean; baseUrl: string | null; userId: string | null; file: string | null }
type Status = {
  wakatime: { configured: boolean; backfill: { done: boolean; oldest: string | null } }
  spotify: { clientConfigured: boolean; clientId: string | null; status: string; lastLiveAt: string | null }
  google: { clientConfigured: boolean; clientId: string | null; status: string }
  jellyfin: Pull & { reportingSince: string | null }
  immich: Pull
  kavita: Pull
  opengym: Pull & { files: string[] }
  screentime: { lastIngestAt: string | null; devices: { id: string; name: string; platform: string }[] }
  youtube: { keySet: boolean; import: { state: string; finishedAt?: string } }
}
type ImportResult = { files: { filename: string; status: string; plays?: { saved: number; replaced: number }; skippedRows?: number }[] }

const { data: status, refresh: refreshStatus } = await useFetch<Status>('/api/settings/status')
const { data: jobs, refresh: refreshJobs } = await useFetch<Job[]>('/api/jobs', { default: () => [] })
const { data: tokens, refresh: refreshTokens } = await useFetch<Token[]>('/api/tokens', { default: () => [] })

const message = ref('')
const fail = (e: unknown) => { message.value = (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? String(e) }

const wakaKey = ref('')
async function saveWaka() {
  message.value = ''
  try {
    await $fetch('/api/sources/wakatime', { method: 'PUT', body: { apiKey: wakaKey.value } })
    wakaKey.value = ''
    message.value = 'WakaTime token saved'
    await refreshStatus()
  } catch (e) { fail(e) }
}

const spotify = reactive({ clientId: '', clientSecret: '' })
async function saveSpotify() {
  message.value = ''
  try {
    await $fetch('/api/sources/spotify/config', { method: 'PUT', body: spotify })
    spotify.clientSecret = ''
    message.value = 'Spotify app saved'
    await refreshStatus()
  } catch (e) { fail(e) }
}

const files = ref<FileList | null>(null)
const uploading = ref(false)
const importResult = ref<ImportResult | null>(null)
async function upload() {
  if (!files.value?.length) return
  uploading.value = true
  message.value = ''
  try {
    const form = new FormData()
    for (const f of files.value) form.append('files', f, f.name)
    await $fetch('/api/imports/spotify', { method: 'POST', body: form })
    message.value = 'Upload received; importing in the background…'
    // The import keeps running on the server even if this page is closed.
    for (;;) {
      await new Promise(r => setTimeout(r, 2000))
      const s = await $fetch<{ state: string; result?: ImportResult; error?: string }>('/api/imports/spotify/status')
      if (s.state === 'done') {
        importResult.value = s.result ?? null
        message.value = 'Spotify import finished'
        break
      }
      if (s.state === 'failed') {
        message.value = `Spotify import failed: ${s.error}`
        break
      }
    }
  } catch (e) { fail(e) } finally { uploading.value = false }
}

const tokenName = ref('')
const newToken = ref('')
async function createToken() {
  try {
    const r = await $fetch<{ token: string }>('/api/tokens', { method: 'POST', body: { name: tokenName.value } })
    newToken.value = r.token
    tokenName.value = ''
    await refreshTokens()
  } catch (e) { fail(e) }
}
async function revoke(id: number) {
  await $fetch(`/api/tokens/${id}`, { method: 'DELETE' })
  await refreshTokens()
}

const pw = reactive({ current: '', next: '', confirm: '' })
async function savePassword() {
  message.value = ''
  if (pw.next !== pw.confirm) {
    message.value = 'The two new passwords do not match'
    return
  }
  try {
    await $fetch('/api/auth/password', { method: 'POST', body: { current: pw.current, next: pw.next } })
    Object.assign(pw, { current: '', next: '', confirm: '' })
    message.value = 'Password changed'
  } catch (e) { fail(e) }
}

const runningJob = ref('')
async function runNow(name: string) {
  runningJob.value = name
  try { await $fetch(`/api/jobs/${name}/run`, { method: 'POST' }) } catch (e) { fail(e) }
  runningJob.value = ''
  await Promise.all([refreshJobs(), refreshStatus()])
}

const refreshAll = () => Promise.all([refreshStatus(), refreshJobs()])

const when = (iso: string | null | undefined) => iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Nairobi' }) : '—'
const origin = useRequestURL().origin
</script>

<template>
  <main>
    <p v-if="message" class="notice" role="status">{{ message }}</p>

    <section>
      <h2>WakaTime</h2>
      <p class="muted">
        {{ status?.wakatime.configured ? 'Connected.' : 'Not connected.' }}
        Backfill: {{ status?.wakatime.backfill.done ? 'done' : 'in progress' }}<span v-if="status?.wakatime.backfill.oldest">, back to {{ status.wakatime.backfill.oldest }}</span>.
      </p>
      <form class="row" @submit.prevent="saveWaka">
        <input v-model="wakaKey" type="password" placeholder="WakaTime personal token" autocomplete="off" style="min-width: 280px">
        <button type="submit">Save token</button>
      </form>
      <p class="muted">
        Get it at <code>wakatime.com/oauth</code> (your personal OAuth token, not the plugin API key).
        If it asks for scopes, allow <code>read_summaries</code>, <code>read_stats</code> and <code>read_heartbeats</code>; durations need the last one.
      </p>
    </section>

    <section>
      <h2>Spotify</h2>
      <p>Status: <strong :class="{ good: status?.spotify.status === 'connected', bad: status?.spotify.status === 'reconnect-needed' }">{{ status?.spotify.status }}</strong>
        <span v-if="status?.spotify.status === 'reconnect-needed'"> — reconnect Spotify with the command below.</span>
        <span class="muted"> · last live check {{ when(status?.spotify.lastLiveAt) }}</span></p>
      <form class="row" @submit.prevent="saveSpotify">
        <input v-model="spotify.clientId" :placeholder="status?.spotify.clientId ?? 'Client ID'" autocomplete="off">
        <input v-model="spotify.clientSecret" type="password" placeholder="Client secret" autocomplete="off">
        <button type="submit">Save app</button>
      </form>
      <p class="muted">The Spotify app's redirect URI must be <code>http://127.0.0.1:8888/callback</code>. Then, on the Mac, from <code>personal-dashboard/dashboard</code>:</p>
      <p><code>DASHBOARD_URL={{ origin }} DASHBOARD_TOKEN=$(cat ~/.config/personal-dashboard/device-token) pnpm tsx scripts/oauth-loopback.ts spotify</code></p>
    </section>

    <section>
      <h2>Import Spotify data export</h2>
      <p class="muted">Upload the .zip Spotify sent you, or the JSON files inside it (Extended streaming history and Account data). Re-uploading is safe.</p>
      <div class="row">
        <input type="file" multiple accept=".json,.zip" @change="files = ($event.target as HTMLInputElement).files">
        <button :disabled="uploading" @click="upload">{{ uploading ? 'Importing…' : 'Import' }}</button>
      </div>
      <div v-if="importResult" class="scroll">
        <table>
          <tr><th>File</th><th>Result</th><th>New plays</th><th>Replaced</th><th>Skipped rows</th></tr>
          <tr v-for="f in importResult.files" :key="f.filename">
            <td>{{ f.filename }}</td><td>{{ f.status }}</td><td>{{ f.plays?.saved ?? '' }}</td><td>{{ f.plays?.replaced ?? '' }}</td><td>{{ f.skippedRows ?? '' }}</td>
          </tr>
        </table>
      </div>
    </section>

    <SettingsYoutubeSettings v-if="status" :key-set="status.youtube.keySet" @message="message = $event" @changed="refreshAll" />

    <template v-if="status">
      <SettingsPullSource
        source="jellyfin" title="Jellyfin" default-url="http://192.168.1.10:8097"
        :configured="status.jellyfin.configured" :base-url="status.jellyfin.baseUrl"
        @message="message = $event" @changed="refreshAll"
      >
        <template #help>Create a key in Jellyfin → Dashboard → API Keys.</template>
        <SettingsJellyfinExtras
          v-if="status.jellyfin.configured" :base-url="status.jellyfin.baseUrl" :user-id="status.jellyfin.userId"
          :reporting-since="status.jellyfin.reportingSince" @message="message = $event" @changed="refreshAll"
        />
      </SettingsPullSource>

      <SettingsPullSource
        source="immich" title="Immich" default-url="http://192.168.1.10:2283"
        :configured="status.immich.configured" :base-url="status.immich.baseUrl"
        @message="message = $event" @changed="refreshAll"
      >
        <template #help>Create a key in Immich → Account settings → API keys (read access to assets and people). Photos stay in Immich; only their time, place and people are recorded.</template>
      </SettingsPullSource>

      <SettingsPullSource
        source="kavita" title="Kavita" default-url="http://192.168.1.10:5150"
        :configured="status.kavita.configured" :base-url="status.kavita.baseUrl"
        @message="message = $event" @changed="refreshAll"
      >
        <template #help>Your key is in Kavita → User settings → API key. Records reading sessions: time, pages and book.</template>
      </SettingsPullSource>

      <SettingsOpengymSettings :files="status.opengym.files" :file="status.opengym.file" @message="message = $event" @changed="refreshAll" />
      <SettingsGoogleSettings :status="status.google.status" :client-id="status.google.clientId" :origin="origin" @message="message = $event" @changed="refreshAll" />
      <SettingsOwntracksSettings />
      <SettingsScreentimeSettings :last-ingest-at="status.screentime.lastIngestAt" :devices="status.screentime.devices" />
    </template>

    <SettingsDoomSettings @message="message = $event" />

    <section>
      <h2>Device tokens</h2>
      <form class="row" @submit.prevent="createToken">
        <input v-model="tokenName" placeholder="Name, e.g. mac" required>
        <button type="submit">Create token</button>
      </form>
      <p v-if="newToken">Copy this now, it won't be shown again: <code>{{ newToken }}</code></p>
      <div class="scroll">
        <table>
          <tr><th>Name</th><th>Created</th><th>Last used</th><th /></tr>
          <tr v-for="t in tokens" :key="t.id" :class="{ muted: t.revokedAt }">
            <td>{{ t.name }}</td><td>{{ when(t.createdAt) }}</td><td>{{ when(t.lastUsedAt) }}</td>
            <td><span v-if="t.revokedAt">revoked</span><button v-else class="link" @click="revoke(t.id)">Revoke</button></td>
          </tr>
        </table>
      </div>
    </section>

    <section>
      <h2>Password</h2>
      <form class="row" @submit.prevent="savePassword">
        <input v-model="pw.current" type="password" placeholder="Current password" autocomplete="current-password" required>
        <input v-model="pw.next" type="password" placeholder="New password (10+ characters)" autocomplete="new-password" minlength="10" required>
        <input v-model="pw.confirm" type="password" placeholder="New password again" autocomplete="new-password" minlength="10" required>
        <button type="submit">Change password</button>
      </form>
    </section>

    <section>
      <h2>Jobs</h2>
      <div class="scroll">
        <table>
          <tr><th>Job</th><th>Schedule</th><th>Last run</th><th>Result</th><th /></tr>
          <tr v-for="j in jobs" :key="j.name">
            <td>{{ j.name }}</td><td><code>{{ j.cron }}</code></td><td>{{ when(j.lastRun?.startedAt) }}</td>
            <td>
              <span v-if="!j.lastRun" class="muted">never</span>
              <span v-else-if="j.lastRun.ok" class="good">ok</span>
              <span v-else-if="j.lastRun.ok === false" class="bad">{{ j.lastRun.error }}</span>
              <span v-else class="muted">running</span>
              <div v-if="j.lastRun?.stats" class="muted"><code>{{ JSON.stringify(j.lastRun.stats) }}</code></div>
            </td>
            <td><button :disabled="runningJob === j.name" @click="runNow(j.name)">{{ runningJob === j.name ? '…' : 'Run now' }}</button></td>
          </tr>
        </table>
      </div>
    </section>

    <section>
      <h2>Debug</h2>
      <p class="muted">The raw event list for any day, handy when a number on a dashboard page looks wrong.</p>
      <NuxtLink to="/events">Open the event list</NuxtLink>
    </section>
  </main>
</template>
