<script setup lang="ts">
import { SOURCES } from '~~/shared/sources'
import type { JobStatus } from '~/utils/diagnose'
import { type SettingsStatus, appSignatureText, jobResult } from '~/utils/settingsSources'
import QRCode from 'qrcode'

// Settings › Account: password, device tokens, every job with its diagnosis, and the debug event list.
type Token = { id: number; name: string; createdAt: string; lastUsedAt: string | null; revokedAt: string | null }
const props = defineProps<{ jobs: JobStatus[]; now: number; apps?: SettingsStatus['apps'] }>()
const emit = defineEmits<{ changed: [] }>()

const fail = (e: unknown) => notify('error', errorText(e))
const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Nairobi', dateStyle: 'medium', timeStyle: 'short' }) : '—')

const pw = reactive({ current: '', next: '', confirm: '' })
async function savePassword() {
  if (pw.next !== pw.confirm) {
    notify('error', 'The two new passwords do not match')
    return
  }
  try {
    await $fetch('/api/auth/password', { method: 'POST', body: { current: pw.current, next: pw.next } })
    Object.assign(pw, { current: '', next: '', confirm: '' })
    notify('ok', 'Password changed')
  } catch (e) { fail(e) }
}

const { data: tokens, refresh: refreshTokens } = await useFetch<Token[]>('/api/tokens', { default: () => [] })
const tokenName = ref('')
const newToken = ref('')
// The phone app sets itself up from this code (addresses + token), as a QR or pasted text.
const setupText = ref('')
const setupQr = ref('')
async function createToken() {
  try {
    const r = await $fetch<{ token: string; setup: string }>('/api/tokens', { method: 'POST', body: { name: tokenName.value } })
    newToken.value = r.token
    setupText.value = r.setup
    setupQr.value = await QRCode.toDataURL(r.setup, { errorCorrectionLevel: 'M', margin: 2, width: 240 })
    tokenName.value = ''
    await refreshTokens()
  } catch (e) { fail(e) }
}
async function revoke(t: Token) {
  try {
    await $fetch(`/api/tokens/${t.id}`, { method: 'DELETE' })
    notify('ok', `Token "${t.name}" revoked`)
    await refreshTokens()
  } catch (e) { fail(e) }
}

// Every job with what its last run means (in Settings a restart cut-off shows as a neutral line).
const rows = computed(() => props.jobs.map(j => ({ job: j, r: jobResult(j, props.now) })))
const failingCount = computed(() => rows.value.filter(x => x.r.tone === 'bad' || x.r.tone === 'warn').length)
const runningJob = ref('')
async function runNow(name: string) {
  runningJob.value = name
  try {
    const r = await $fetch<{ ok: boolean; error?: string }>(`/api/jobs/${name}/run`, { method: 'POST' })
    notify(r.ok ? 'ok' : 'error', r.ok ? `${name} ran` : `${name} failed: ${r.error ?? 'no reason given'}`)
  } catch (e) {
    const running = (e as { data?: { running?: boolean } } | null)?.data?.running
    if (running) notify('ok', 'Already running; it will finish on its own')
    else fail(e)
  }
  runningJob.value = ''
  emit('changed')
}
</script>

<template>
  <section id="account" class="st-section" aria-labelledby="account-h">
    <h2 id="account-h" class="st-section-h">Account</h2>

    <SettingsPanel id="password" title="Password">
      <form class="st-form" @submit.prevent="savePassword">
        <div class="st-field">
          <UiLabel for="pw-current">Current password</UiLabel>
          <UiInput id="pw-current" v-model="pw.current" type="password" autocomplete="current-password" required />
        </div>
        <div class="st-field">
          <UiLabel for="pw-next">New password (10+ characters)</UiLabel>
          <UiInput id="pw-next" v-model="pw.next" type="password" autocomplete="new-password" minlength="10" required />
        </div>
        <div class="st-field">
          <UiLabel for="pw-confirm">New password again</UiLabel>
          <UiInput id="pw-confirm" v-model="pw.confirm" type="password" autocomplete="new-password" minlength="10" required />
        </div>
        <UiButton type="submit">Change password</UiButton>
      </form>
    </SettingsPanel>

    <SettingsPanel id="tokens" title="Device tokens" sub="For the phone app, the Mac helper, the browser extension and OwnTracks on each phone">
      <form class="st-form" @submit.prevent="createToken">
        <div class="st-field">
          <UiLabel for="token-name">Name</UiLabel>
          <UiInput id="token-name" v-model="tokenName" placeholder="e.g. android, mac, chrome-mac" required />
        </div>
        <UiButton type="submit">Create token</UiButton>
      </form>
      <div v-if="newToken" class="st-block tk-new" role="status">
        <div class="min-w-0">
          <p class="st-help">Copy this now; it won't be shown again:</p>
          <code class="st-cmd">{{ newToken }}</code>
          <p class="st-help tk-setup-help">Setting up the phone app? Scan the code, or paste this into "Paste instead":</p>
          <code class="st-cmd tk-setup">{{ setupText }}</code>
        </div>
        <figure v-if="setupQr" class="tk-qr">
          <img :src="setupQr" width="200" height="200" alt="QR code to set up the phone app">
          <figcaption class="tk-meta">Scan this in the phone app</figcaption>
        </figure>
      </div>
      <ul class="tk-list">
        <li v-for="t in tokens" :key="t.id" :class="['tk-row', t.revokedAt && 'tk-revoked']">
          <div class="min-w-0">
            <b class="tk-name">{{ t.name }}</b>
            <span class="tk-meta">created {{ when(t.createdAt) }} · last used {{ when(t.lastUsedAt) }}</span>
          </div>
          <span v-if="t.revokedAt" class="tk-meta">revoked</span>
          <UiButton v-else type="button" variant="ghost" size="sm" class="text-muted-foreground" @click="revoke(t)">Revoke</UiButton>
        </li>
      </ul>
    </SettingsPanel>

    <SettingsPanel v-if="apps?.length" id="phone-apps" title="Hearth on your phones" sub="The phone app on each phone, and when the iPhone's copy must be re-signed">
      <ul class="tk-list">
        <li v-for="a in apps" :key="a.id" class="tk-row">
          <div class="min-w-0">
            <b class="tk-name">{{ a.platform === 'ios' ? 'iPhone' : a.platform === 'android' ? 'Android' : a.name }}</b>
            <span class="tk-meta">token {{ a.name }} · health sent {{ when(a.lastHealthAt) }}<template v-if="appSignatureText(a.expiry).line"> · {{ appSignatureText(a.expiry).line }}</template></span>
          </div>
          <span v-if="appSignatureText(a.expiry).badge" class="ap-warn">{{ appSignatureText(a.expiry).badge }}</span>
        </li>
      </ul>
      <p class="st-help">To re-sign, plug the iPhone into the Mac (or join the same Wi-Fi) and run <code>apps/flutter/tool/ios_resign.sh</code>. The app keeps its data.</p>
    </SettingsPanel>

    <SettingsPanel id="jobs" title="Jobs" :sub="failingCount ? `${failingCount} failing · what each sync job last did` : 'What each sync job last did'">
      <SettingsMore :label="`Show all ${jobs.length} jobs`">
        <ul class="jb-list">
          <li v-for="r in rows" :key="r.job.name" class="jb-row">
            <div class="jb-main">
              <div class="jb-name">
                <b>{{ r.job.name }}</b>
                <span v-if="r.job.source" class="tk-meta">{{ SOURCES[r.job.source].label }}</span>
                <code class="jb-cron">{{ r.job.manual ? 'by hand' : r.job.cron }}</code>
              </div>
              <p class="tk-meta jb-when">Last run {{ when(r.job.lastRun?.startedAt) }}</p>
              <p :class="['jb-result', `jb-${r.r.tone}`]">{{ r.r.title }}</p>
              <p v-if="r.r.action" class="tk-meta">{{ r.r.action }}</p>
              <p v-if="r.job.lastRun?.ok === false && r.job.lastRun.error" class="jb-raw"><code>{{ r.job.lastRun.error }}</code></p>
              <p v-if="r.job.lastRun?.stats" class="jb-raw"><code>{{ JSON.stringify(r.job.lastRun.stats) }}</code></p>
            </div>
            <UiButton type="button" variant="outline" size="sm" :disabled="runningJob === r.job.name" @click="runNow(r.job.name)">{{ runningJob === r.job.name ? 'Running…' : 'Run now' }}</UiButton>
          </li>
        </ul>
      </SettingsMore>
    </SettingsPanel>

    <SettingsPanel id="debug" title="Debug" sub="The raw event list for any day, handy when a number on a page looks wrong">
      <div class="st-form"><UiButton as-child variant="outline"><NuxtLink to="/events">Open the event list</NuxtLink></UiButton></div>
    </SettingsPanel>
  </section>
</template>

<style scoped>
.tk-new { display: flex; flex-wrap: wrap; gap: 16px; align-items: flex-start; }
.tk-new > div { flex: 1 1 260px; }
.tk-setup-help { margin-top: 12px; }
.tk-setup { overflow-wrap: anywhere; white-space: pre-wrap; font-size: 11px; }
.tk-qr { margin: 0; display: flex; flex-direction: column; align-items: center; gap: 6px; }
/* The QR keeps a white ground in dark mode too: scanners need dark modules on light. */
.tk-qr img { width: 200px; height: 200px; border-radius: 8px; background: #fff; image-rendering: pixelated; }
.tk-list, .jb-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.tk-row, .jb-row { display: flex; align-items: center; justify-content: space-between; gap: 8px 16px; padding: 10px 0; border-top: 1px solid var(--line); }
.tk-row > div { display: flex; flex-direction: column; gap: 2px; }
.tk-name { overflow-wrap: anywhere; }
.tk-meta { font-size: 12.5px; color: var(--text-muted); margin: 0; }
.ap-warn { font-size: 12px; font-weight: 500; padding: 2px 8px; border-radius: 8px; white-space: nowrap; color: var(--bad); background: color-mix(in srgb, var(--bad) 12%, transparent); }
.tk-revoked { opacity: .6; }
.jb-row { align-items: flex-start; }
.jb-main { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 2px; }
.jb-name { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; }
.jb-cron { font-size: 12px; }
.jb-result { margin: 2px 0 0; font-size: 13.5px; }
.jb-good { color: var(--good); }
.jb-bad { color: var(--bad); }
.jb-warn { color: rgb(217 119 6); }
.jb-muted { color: var(--text-muted); }
.jb-raw { margin: 2px 0 0; font-size: 12px; color: var(--text-muted); overflow-wrap: anywhere; }
.jb-raw code { word-break: break-all; }
</style>
