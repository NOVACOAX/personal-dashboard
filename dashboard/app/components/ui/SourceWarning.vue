<script setup lang="ts">
import type { SourceId } from '~~/shared/sources'
import { SOURCES } from '~~/shared/sources'
import type { JobStatus } from '~/utils/diagnose'

// Under a page's heading: for each source the page reads that is failing, what's wrong and what to do (spec, Phase 4),
// so the page's numbers read as "up to then" rather than as real zeros. Several failing sources stack.
const props = defineProps<{ sources: SourceId[] }>()
const { data: jobs, refresh } = useFetch<JobStatus[]>('/api/jobs', { server: false, lazy: true, default: () => [] })
const rows = computed(() => pageDiagnoses(jobs.value ?? [], props.sources, Date.now()))
</script>

<template>
  <div v-if="rows.length" class="source-warnings">
    <DiagnosisRow
      v-for="r in rows" :key="r.source" :source="r.source" :d="r.d" :jobs="r.jobs"
      :settings-link="`/settings#${SOURCES[r.source].anchor}`" @done="refresh()"
    />
  </div>
</template>

<style scoped>
.source-warnings { display: flex; flex-direction: column; gap: 8px; }
</style>
