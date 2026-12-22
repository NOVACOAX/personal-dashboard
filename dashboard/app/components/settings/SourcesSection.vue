<script setup lang="ts">
import type { JobStatus } from '~/utils/diagnose'
import type { SettingsStatus } from '~/utils/settingsSources'

// Settings › Sources: one card per source that the dashboard pulls from, with its status and controls.
defineProps<{ status: SettingsStatus; jobs: JobStatus[]; now: number; origin: string }>()
const emit = defineEmits<{ changed: [] }>()
const changed = () => emit('changed')
</script>

<template>
  <section id="sources" class="st-section" aria-labelledby="sources-h">
    <h2 id="sources-h" class="st-section-h">Sources</h2>
    <SettingsSourceCard source="wakatime" sub="Coding time" :jobs="jobs" :now="now" :configured="status.wakatime.configured" disconnect @changed="changed">
      <SettingsWakatimeSettings :backfill="status.wakatime.backfill" @changed="changed" />
    </SettingsSourceCard>

    <SettingsSourceCard
      source="spotify" sub="Music: what you play, and what's playing now" :jobs="jobs" :now="now"
      :configured="status.spotify.status !== 'not-configured'" :oauth-status="status.spotify.status" disconnect @changed="changed"
    >
      <SettingsSpotifySettings :client-id="status.spotify.clientId" :last-live-at="status.spotify.lastLiveAt" :origin="origin" @changed="changed" />
    </SettingsSourceCard>

    <SettingsSourceCard
      source="google" sub="Your calendar's events" :jobs="jobs" :now="now"
      :configured="status.google.status !== 'not-configured'" :oauth-status="status.google.status" disconnect @changed="changed"
    >
      <SettingsGoogleSettings :client-id="status.google.clientId" :origin="origin" @changed="changed" />
    </SettingsSourceCard>

    <SettingsSourceCard source="jellyfin" sub="Watching: episodes, films, live TV" :jobs="jobs" :now="now" :configured="status.jellyfin.configured" disconnect @changed="changed">
      <SettingsPullSource source="jellyfin" title="Jellyfin" default-url="http://192.168.1.10:8097" :configured="status.jellyfin.configured" :base-url="status.jellyfin.baseUrl" @changed="changed">
        <template #help>Create a key in Jellyfin → Dashboard → API Keys.</template>
        <SettingsJellyfinExtras
          v-if="status.jellyfin.configured" :base-url="status.jellyfin.baseUrl" :user-id="status.jellyfin.userId"
          :reporting-since="status.jellyfin.reportingSince" @changed="changed"
        />
      </SettingsPullSource>
    </SettingsSourceCard>

    <SettingsSourceCard source="immich" sub="Photos: time, place and people" :jobs="jobs" :now="now" :configured="status.immich.configured" disconnect @changed="changed">
      <SettingsPullSource source="immich" title="Immich" default-url="http://192.168.1.10:2283" :configured="status.immich.configured" :base-url="status.immich.baseUrl" @changed="changed">
        <template #help>Create a key in Immich → Account settings → API keys (read access to assets and people; add <code>person.update</code> so names you give faces on the dashboard can be written into Immich). Photos stay in Immich; only their time, place and people are recorded.</template>
      </SettingsPullSource>
    </SettingsSourceCard>

    <SettingsSourceCard source="kavita" sub="Reading: sessions, pages and books" :jobs="jobs" :now="now" :configured="status.kavita.configured" disconnect @changed="changed">
      <SettingsPullSource source="kavita" title="Kavita" default-url="http://192.168.1.10:5150" :configured="status.kavita.configured" :base-url="status.kavita.baseUrl" @changed="changed">
        <template #help>Your key is in Kavita → User settings → API key. Records reading sessions: time, pages and book.</template>
      </SettingsPullSource>
    </SettingsSourceCard>

    <SettingsSourceCard source="chirp" sub="Journal: entries on the Timeline, the Journaling habit, book notes" :jobs="jobs" :now="now" :configured="status.chirp.configured" disconnect @changed="changed">
      <SettingsPullSource source="chirp" title="Chirp Journal" default-url="http://192.168.1.10:8795" :configured="status.chirp.configured" :base-url="status.chirp.baseUrl" @changed="changed">
        <template #help>Make a key on your Chirp server's web page with Read entries, Write entries and Upload media. Leave out locked entries: the vault stays on your phone. The dashboard keeps only each entry's time, first line and mood.</template>
      </SettingsPullSource>
    </SettingsSourceCard>

    <SettingsSourceCard
      source="opengym" sub="Workouts and weigh-ins" :jobs="jobs" :now="now"
      :configured="status.opengym.files.length > 0 && !status.opengym.disabled" disconnect @changed="changed"
    >
      <SettingsOpengymSettings :files="status.opengym.files" :file="status.opengym.file" :web-url="status.opengym.webUrl" :disabled="status.opengym.disabled" @changed="changed" />
    </SettingsSourceCard>

    <SettingsSourceCard source="owntracks" sub="Location from your phones" :jobs="jobs" :now="now" :configured="true" @changed="changed">
      <SettingsOwntracksSettings />
    </SettingsSourceCard>

    <SettingsSourceCard source="youtube" sub="Video lengths and categories for YouTube plays" :jobs="jobs" :now="now" :configured="status.youtube.keySet" disconnect @changed="changed">
      <SettingsYoutubeSettings :key-set="status.youtube.keySet" @changed="changed" />
    </SettingsSourceCard>
  </section>
</template>
