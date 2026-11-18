<script setup lang="ts">
defineProps<{ lastIngestAt: string | null; devices: { id: string; name: string; platform: string }[] }>()
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Nairobi' })
</script>

<template>
  <section>
    <h2>Screen time (Mac and iPhone)</h2>
    <p v-if="lastIngestAt" class="muted">
      <span class="good">Receiving</span>: last upload {{ when(lastIngestAt) }} from
      {{ devices.map(d => `${d.name} (${d.platform})`).join(', ') }}.
      iPhone usage reaches the Mac on Apple's schedule, often up to a day later.
    </p>
    <p v-else class="muted">Nothing received yet.</p>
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
