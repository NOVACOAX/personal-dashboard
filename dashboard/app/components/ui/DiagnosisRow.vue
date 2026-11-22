<script setup lang="ts">
import { CircleAlert, Info, TriangleAlert } from 'lucide-vue-next'
import type { SourceId } from '~~/shared/sources'
import type { Diagnosis } from '~/utils/diagnose'

// One source's diagnosis as a shadcn Alert: what's wrong (bold), what to do, how long, a link, and "Try again now".
// Used under a page's heading (SourceWarning) and on a source's card in Settings.
const props = withDefaults(defineProps<{ source: SourceId; d: Diagnosis; tryAgain?: boolean; settingsLink?: string | null; jobs?: readonly string[] }>(), { tryAgain: true, settingsLink: null })
const emit = defineEmits<{ done: [] }>()
// An external link (Google's console) opens in a new tab; Settings links stay in the app.
const external = computed(() => /^https:\/\//.test(props.d.link?.href ?? ''))
</script>

<template>
  <UiAlert
    :variant="d.tone === 'bad' ? 'destructive' : 'default'" role="status"
    :class="['diag-row', d.tone === 'bad' && 'border-bad/40', d.tone === 'warn' && 'border-amber-500/50 [&>svg]:text-amber-600 dark:[&>svg]:text-amber-400']"
  >
    <CircleAlert v-if="d.tone === 'bad'" aria-hidden="true" />
    <TriangleAlert v-else-if="d.tone === 'warn'" aria-hidden="true" />
    <Info v-else aria-hidden="true" />
    <UiAlertTitle class="line-clamp-none [overflow-wrap:anywhere]">{{ d.title }}</UiAlertTitle>
    <UiAlertDescription class="diag-body">
      <p class="diag-action">
        {{ d.action }}<template v-if="d.since"><span class="diag-dot" aria-hidden="true"> · </span><span class="diag-since">{{ d.since }}</span></template>
      </p>
      <div class="diag-tools">
        <a v-if="d.link && external" :href="d.link.href" target="_blank" rel="noopener noreferrer" class="diag-link">{{ d.link.label }}</a>
        <NuxtLink v-else-if="d.link" :to="d.link.href" class="diag-link">{{ d.link.label }}</NuxtLink>
        <NuxtLink v-if="settingsLink && settingsLink !== d.link?.href" :to="settingsLink" class="diag-link">Check in Settings</NuxtLink>
        <TryAgain v-if="tryAgain && d.retry !== false" :source="source" :jobs="jobs?.length ? jobs : undefined" class="diag-try text-foreground" @done="emit('done')" />
      </div>
    </UiAlertDescription>
  </UiAlert>
</template>

<style scoped>
.diag-body { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; width: 100%; }
.diag-action { margin: 0; color: var(--text-muted); flex: 1 1 16rem; min-width: 0; overflow-wrap: anywhere; }
.diag-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; margin-left: auto; }
.diag-link { color: var(--foreground); text-decoration: underline; text-underline-offset: 4px; font-size: 13px; }
.diag-link:hover { color: var(--brand-text); }
</style>
