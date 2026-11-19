<script setup lang="ts">
import type { SourceJob } from '~/utils/syncHealth'

// Under a page's heading: which of the sources it reads failed its last sync, and when it last synced well
// (spec §10), so the page's numbers read as "up to then" rather than as real zeros.
const props = defineProps<{ sources: Record<string, string> }>()
const { data: jobs } = useFetch<SourceJob[]>('/api/jobs', { server: false, lazy: true, default: () => [] })
const notes = computed(() => pageSyncNotes(jobs.value ?? [], props.sources, Date.now()))
</script>

<template>
  <div v-if="notes.length" class="src-warn" role="status">
    <span v-for="n in notes" :key="n">{{ n }}</span>
    <NuxtLink to="/settings">Check in Settings</NuxtLink>
  </div>
</template>

<style scoped>
.src-warn { display: flex; flex-wrap: wrap; gap: 4px 14px; align-items: center; font-size: 12.5px; color: var(--bad); border: 1px solid color-mix(in srgb, var(--bad) 40%, var(--line)); border-radius: 8px; padding: 8px 12px; }
.src-warn a { color: var(--text); margin-left: auto; }
</style>
