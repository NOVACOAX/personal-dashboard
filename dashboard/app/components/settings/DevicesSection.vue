<script setup lang="ts">
import type { JobStatus } from '~/utils/diagnose'
import type { SettingsStatus } from '~/utils/settingsSources'

// Settings › Screen time & devices: what sends screen time (the Mac helper, the browser extension, the TV),
// what counts as doom-scrolling, and app names.
defineProps<{ status: SettingsStatus; jobs: JobStatus[]; now: number; origin: string }>()
const emit = defineEmits<{ changed: [] }>()
</script>

<template>
  <section id="devices" class="st-section" aria-labelledby="devices-h">
    <h2 id="devices-h" class="st-section-h">Screen time &amp; devices</h2>
    <SettingsSourceCard
      source="screentime" sub="The Mac's and the iPhone's Screen Time, sent by the Mac helper" :jobs="jobs" :now="now"
      :configured="Boolean(status.screentime.lastIngestAt)" @changed="emit('changed')"
    >
      <SettingsScreentimeSettings :last-ingest-at="status.screentime.lastIngestAt" :devices="status.screentime.devices" />
    </SettingsSourceCard>

    <SettingsPanel id="extension" title="Browser extension" sub="Website time and YouTube videos from Chrome on the Mac">
      <div class="st-block">
        <p class="st-help">
          It counts time on the active tab's website (the site name only, never the full address; private windows are ignored) and, on
          youtube.com, each video you watch and how many seconds actually played. It sends every minute.
        </p>
        <p class="st-help">In its options, the dashboard address is its Tailscale HTTPS one (the first of <code>APP_URLS</code>), for example:</p>
        <code class="st-cmd">https://home-server.example.ts.net:10000</code>
        <p class="st-help">and the device token is one from Account › Device tokens, named after the browser (e.g. <code>chrome-mac</code>). Set-up steps are in <code>browser-extension/README.md</code>.</p>
      </div>
    </SettingsPanel>

    <SettingsSourceCard source="tv" sub="App time and YouTube on the TV, over ADB" :jobs="jobs" :now="now" :configured="true" @changed="emit('changed')">
      <SettingsTvSettings />
    </SettingsSourceCard>

    <SettingsPanel id="doom" title="Doom-scrolling" sub="What counts as doom-scrolling on Today, and the daily limit">
      <SettingsDoomSettings />
    </SettingsPanel>

    <SettingsPanel id="app-names" title="App names" sub="Name apps the App Store doesn't know">
      <SettingsAppNames />
    </SettingsPanel>
  </section>
</template>
