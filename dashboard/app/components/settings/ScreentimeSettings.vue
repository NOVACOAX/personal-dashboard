<script setup lang="ts">
import { tvStatusLine, type TvStatusView } from '~/utils/tv'

defineProps<{ lastIngestAt: string | null; devices: { id: string; name: string; platform: string }[] }>()
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Nairobi' })

const { data: tv, refresh: refreshTv } = await useFetch<{ address: string; status: TvStatusView | null }>('/api/settings/tv')
const tvLine = computed(() => tvStatusLine(tv.value?.status ?? null))
const address = ref(tv.value?.address ?? '')
watch(() => tv.value?.address, (a) => { if (a) address.value = a })

async function saveAddress() {
  try {
    await $fetch('/api/settings/tv', { method: 'PUT', body: { address: address.value } })
    await refreshTv()
    notify('ok', `TV address saved: ${address.value.trim()}`)
  } catch (e) { notify('error', errorText(e)) }
}
</script>

<template>
  <section>
    <h2>Screen time (Mac, iPhone and TV)</h2>
    <p v-if="lastIngestAt" class="muted">
      <span class="good">Receiving</span>: last upload {{ when(lastIngestAt) }} from
      {{ devices.filter(d => d.platform !== 'androidtv').map(d => `${d.name} (${d.platform})`).join(', ') }}.
      iPhone usage reaches the Mac on Apple's schedule, often up to a day later.
    </p>
    <p v-else class="muted">Nothing received yet.</p>
    <p class="tv-line">
      <span>TV (Living Room TV): </span><span :class="tvLine.tone">{{ tvLine.text }}</span>
    </p>
    <form class="row" @submit.prevent="saveAddress">
      <label>TV address (ADB) <input v-model="address" required autocomplete="off" spellcheck="false" placeholder="192.168.1.20:5555" style="width: 190px"></label>
      <button type="submit">Save</button>
    </form>
    <details class="muted">
      <summary>Set up the Mac helper</summary>
      <ol>
        <li>On the Mac: <code>cd ~/Developer/personal-dashboard/mac-helper &amp;&amp; ./install.sh</code></li>
        <li>System Settings → Privacy &amp; Security → Full Disk Access → <strong>+</strong> → the helper path the installer prints. (Needed again after every rebuild.)</li>
        <li>Check: <code>~/Library/Application\ Support/PersonalDashboard/screentime-helper --diagnose</code></li>
      </ol>
    </details>
  </section>
</template>

<style scoped>
.tv-line { margin: 0; }
.tv-line .bad { color: var(--bad); }
</style>
