<script setup lang="ts">
import type { JobStatus } from '~/utils/diagnose'
import { cardDiagnosis, notionReportLines } from '~/utils/settingsSources'

// Settings › Imports: files you upload once (Spotify's data export, Google Takeout) and the Notion import.
const props = defineProps<{ jobs: JobStatus[]; now: number }>()
const emit = defineEmits<{ changed: [] }>()
const notion = computed(() => props.jobs.find(j => j.name === 'notion-books') ?? null)
const notionDiagnosis = computed(() => cardDiagnosis(props.jobs, 'notion', props.now))
const notionWhen = computed(() => {
  const at = notion.value?.lastRun?.finishedAt
  return at ? new Date(at).toLocaleString('en-GB', { timeZone: 'Africa/Nairobi', dateStyle: 'medium', timeStyle: 'short' }) : null
})
const notionLines = computed(() => (notion.value?.lastRun?.ok ? notionReportLines(notion.value.lastRun.stats) : []))
</script>

<template>
  <section id="imports" class="st-section" aria-labelledby="imports-h">
    <h2 id="imports-h" class="st-section-h">Imports</h2>
    <SettingsPanel id="spotify-import" title="Spotify data export" sub="Your whole listening history, from the export Spotify emails you">
      <SettingsSpotifyImport />
    </SettingsPanel>
    <SettingsPanel id="youtube-import" title="YouTube Takeout" sub="Everything you watched and listened to on YouTube, from Google Takeout">
      <SettingsYoutubeImport @changed="emit('changed')" />
    </SettingsPanel>
    <SettingsPanel id="notion" title="Notion Book Tracker" sub="Books, notes and highlights from your old Notion tracker (read once; runs only by hand)">
      <DiagnosisRow v-if="notionDiagnosis" source="notion" :d="notionDiagnosis" :try-again="false" />
      <div class="st-block">
        <p v-if="!notion?.lastRun" class="st-help">Not imported yet.</p>
        <template v-else-if="notion.lastRun.ok">
          <p class="st-help">Last import {{ notionWhen }}:</p>
          <ul class="st-bullets">
            <li v-for="l in notionLines" :key="l">{{ l }}</li>
          </ul>
        </template>
        <p v-else-if="notion.lastRun.ok === null" class="st-help">Importing now…</p>
        <div class="st-form">
          <TryAgain source="notion" :jobs="['notion-books']" label="Import again" done="finished" @done="emit('changed')" />
          <span class="st-help">Safe to run again: it only fills what's empty and never overwrites your edits.</span>
        </div>
      </div>
    </SettingsPanel>
  </section>
</template>
