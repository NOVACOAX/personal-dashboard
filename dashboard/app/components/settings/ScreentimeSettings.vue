<script setup lang="ts">
// The Mac helper's uploads (the Mac's and the iPhone's Screen Time), and how to set the helper up.
defineProps<{ lastIngestAt: string | null; devices: { id: string; name: string; platform: string }[] }>()
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Nairobi' })
</script>

<template>
  <div class="st-block">
    <p v-if="lastIngestAt" class="st-help">
      Last upload {{ when(lastIngestAt) }} from
      {{ devices.filter(d => d.platform !== 'androidtv').map(d => `${d.name} (${d.platform})`).join(', ') }}.
      iPhone usage reaches the Mac on Apple's schedule, often up to a day later.
    </p>
    <p v-else class="st-help">Nothing received yet.</p>
    <SettingsMore label="Set up the Mac helper">
      <ol class="st-steps">
        <li>On the Mac: <code>cd ~/Developer/personal-dashboard/mac-helper &amp;&amp; ./install.sh</code></li>
        <li>System Settings → Privacy &amp; Security → Full Disk Access → <strong>+</strong> → the helper path the installer prints. (Needed again after every rebuild.)</li>
        <li>Check: <code>~/Library/Application\ Support/PersonalDashboard/screentime-helper --diagnose</code></li>
      </ol>
    </SettingsMore>
  </div>
</template>
