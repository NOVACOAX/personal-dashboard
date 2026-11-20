<script setup lang="ts">
import type { SourceJob } from '~/utils/syncHealth'
import { TriangleAlert } from 'lucide-vue-next'

// Under a page's heading (shadcn Alert): which of the sources it reads failed its last sync, and when it last
// synced well (spec §10), so the page's numbers read as "up to then" rather than as real zeros.
const props = defineProps<{ sources: Record<string, string> }>()
const { data: jobs } = useFetch<SourceJob[]>('/api/jobs', { server: false, lazy: true, default: () => [] })
const notes = computed(() => pageSyncNotes(jobs.value ?? [], props.sources, Date.now()))
</script>

<template>
  <UiAlert v-if="notes.length" variant="destructive" role="status" class="border-bad/40">
    <TriangleAlert aria-hidden="true" />
    <UiAlertDescription class="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[13px]">
      <span v-for="n in notes" :key="n">{{ n }}</span>
      <NuxtLink to="/settings" class="ml-auto text-foreground underline-offset-4 hover:underline">Check in Settings</NuxtLink>
    </UiAlertDescription>
  </UiAlert>
</template>
