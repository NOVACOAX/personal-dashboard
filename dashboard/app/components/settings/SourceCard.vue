<script setup lang="ts">
import { buttonVariants } from '@/components/shadcn/button'
import { SOURCES, type SourceId } from '~~/shared/sources'
import type { JobStatus } from '~/utils/diagnose'
import { cardDiagnosis, cardJobs, lastSyncText, sourceBadge } from '~/utils/settingsSources'

// One source in Settings: name, status badge and last sync; what's wrong and "Try again now" when failing; the
// source's own controls (slot); and Disconnect, behind a confirm dialog, where the source can be disconnected.
const props = withDefaults(defineProps<{
  source: SourceId
  jobs: JobStatus[]
  configured: boolean
  oauthStatus?: string
  /** Show Disconnect (only while connected). */
  disconnect?: boolean
  /** A line under the name, e.g. what the source records. */
  sub?: string
  now: number
}>(), { disconnect: false })
const emit = defineEmits<{ changed: [] }>()

const info = computed(() => SOURCES[props.source])
const diagnosis = computed(() => cardDiagnosis(props.jobs, props.source, props.now))
const badge = computed(() => sourceBadge({ configured: props.configured, oauthStatus: props.oauthStatus, diagnosis: diagnosis.value }))
const lastSync = computed(() => (props.configured ? lastSyncText(props.jobs, props.source, props.now) : null))
// A link back to this same card is no use here.
const shown = computed(() => {
  const d = diagnosis.value
  // Not connected: the badge says so, and an older failure no longer matters.
  if (!d || !props.configured) return null
  return d.link?.href.startsWith('/settings') ? { ...d, link: undefined } : d
})

const confirming = ref(false)
const busy = ref(false)
async function doDisconnect() {
  busy.value = true
  try {
    await $fetch(`/api/sources/${props.source}`, { method: 'DELETE' })
    notify('ok', `${info.value.label} disconnected`)
    emit('changed')
  } catch (e) { notify('error', errorText(e)) } finally { busy.value = false; confirming.value = false }
}
</script>

<template>
  <UiCard :id="info.anchor" class="src-card gap-4 rounded-[10px] p-(--pad) shadow-none">
    <div class="src-head">
      <div class="min-w-0">
        <h3 class="src-name">{{ info.label }}</h3>
        <p v-if="sub" class="src-sub">{{ sub }}</p>
      </div>
      <div class="src-state">
        <span v-if="lastSync" class="src-sync">{{ lastSync }}</span>
        <UiBadge variant="outline" :class="['src-badge', `src-badge-${badge.tone}`]">{{ badge.label }}</UiBadge>
      </div>
    </div>
    <DiagnosisRow v-if="shown" :source="source" :d="shown" :jobs="cardJobs(jobs, source)" @done="emit('changed')" />
    <slot />
    <div v-if="disconnect && configured" class="src-foot">
      <UiButton type="button" variant="ghost" size="sm" class="text-muted-foreground" :disabled="busy" @click="confirming = true">Disconnect</UiButton>
    </div>
    <UiAlertDialog :open="confirming" @update:open="v => (confirming = v)">
      <UiAlertDialogContent>
        <UiAlertDialogHeader>
          <UiAlertDialogTitle>Disconnect {{ info.label }}?</UiAlertDialogTitle>
          <UiAlertDialogDescription>
            The dashboard stops syncing it and forgets its key or sign-in. What's already recorded stays.
            <template v-if="info.reconnect === 'oauth'"> The app's client id and secret are kept, so reconnecting needs only the sign-in.</template>
          </UiAlertDialogDescription>
        </UiAlertDialogHeader>
        <UiAlertDialogFooter>
          <UiAlertDialogCancel>Cancel</UiAlertDialogCancel>
          <UiAlertDialogAction :class="buttonVariants({ variant: 'destructive' })" :disabled="busy" @click.prevent="doDisconnect">Disconnect</UiAlertDialogAction>
        </UiAlertDialogFooter>
      </UiAlertDialogContent>
    </UiAlertDialog>
  </UiCard>
</template>

<style scoped>
.src-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px 16px; flex-wrap: wrap; }
.src-name { margin: 0; font-size: 15px; font-weight: 600; line-height: 1.3; }
.src-sub { margin: 2px 0 0; font-size: 13px; color: var(--text-muted); }
.src-state { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.src-sync { font-size: 12.5px; color: var(--text-muted); }
.src-badge-good { color: var(--good); border-color: color-mix(in srgb, var(--good) 40%, transparent); }
.src-badge-bad { color: var(--bad); border-color: color-mix(in srgb, var(--bad) 45%, transparent); }
.src-badge-warn { color: rgb(217 119 6); border-color: rgb(245 158 11 / .5); }
.src-badge-muted { color: var(--text-muted); }
.src-foot { display: flex; justify-content: flex-end; margin-top: -6px; }
</style>
