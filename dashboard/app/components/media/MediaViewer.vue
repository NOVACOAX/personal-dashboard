<script setup lang="ts">
import type { PhotoInfo } from '~~/shared/types/photos'
import { ChevronLeft, ChevronRight, ExternalLink, Info, LoaderCircle, Play, X } from 'lucide-vue-next'
import { fmtBytes, fmtDuration, forgetFailures, stepIndex } from '~/utils/viewer'

// The full-page photo/video viewer, mounted once in the layout and opened through useMediaViewer().
// Centre: the photo (Immich's preview size) or the video (streamed through /api/photos/:id/video, so it seeks).
// Right: what Immich knows about it (shown by default on desktop, behind the info button on phones).
// Bottom: the rest of the set as a film strip. ← → step, Esc closes.
const { state, show, close } = useMediaViewer()
const narrow = useNarrow()
const route = useRoute()
// Back (Android's gesture, the browser button) changes the page under the dialog: close with it.
watch(() => route.fullPath, () => { if (state.value) close() })

const isOpen = computed(() => !!state.value)
const ids = computed(() => state.value?.ids ?? [])
const index = computed(() => state.value?.index ?? 0)
const current = computed(() => ids.value[index.value] ?? null)
const many = computed(() => ids.value.length > 1)

// ---- info, fetched once per asset ----
type Loaded = PhotoInfo | { error: string }
const infos = reactive(new Map<string, Loaded>())
// A failed lookup is asked again next time the viewer opens (Immich may be back by then).
watch(() => !!state.value, (open) => { if (open) forgetFailures(infos) })
watch(current, async (id) => {
  if (!id || infos.has(id)) return
  try { infos.set(id, await $fetch<PhotoInfo>(`/api/photos/${encodeURIComponent(id)}/info`)) } catch (e) { infos.set(id, { error: errorText(e) }) }
}, { immediate: true })
const loaded = computed(() => (current.value ? infos.get(current.value) ?? null : null))
const info = computed(() => (loaded.value && !('error' in loaded.value) ? loaded.value : null))
const infoError = computed(() => (loaded.value && 'error' in loaded.value ? loaded.value.error : null))
const isVideo = computed(() => !!current.value && (state.value?.videos[current.value] !== undefined || !!info.value?.isVideo))
const videoLength = (id: string) => state.value?.videos[id]

// ---- the picture or video itself ----
const mediaState = ref<'loading' | 'ready' | 'failed'>('loading')
watch([current, isVideo], () => { mediaState.value = 'loading' })
const preview = (id: string) => `/api/photos/${encodeURIComponent(id)}/thumbnail?size=preview`
const thumb = (id: string) => `/api/photos/${encodeURIComponent(id)}/thumbnail`
const video = (id: string) => `/api/photos/${encodeURIComponent(id)}/video`

// ---- the info panel: open by default on desktop, closed on phones ----
const showInfo = ref(true)
watch(isOpen, (o) => { if (o) showInfo.value = !narrow.value })

// ---- Open in Immich: the address only, fetched the first time the viewer opens ----
const immich = ref<string | null>(null)
let linksAsked = false
watch(isOpen, async (o) => {
  if (!o || linksAsked) return
  linksAsked = true
  try { immich.value = (await $fetch<{ immich: string | null }>('/api/sources/links')).immich } catch { linksAsked = false }
})
const immichLink = computed(() => (immich.value && current.value ? `${immich.value.replace(/\/+$/, '')}/photos/${encodeURIComponent(current.value)}` : null))

// ---- stepping ----
const step = (delta: 1 | -1) => show(stepIndex(index.value, delta, ids.value.length))
function onKey(e: KeyboardEvent) {
  if (e.target instanceof HTMLInputElement) return
  // On Video.js's progress bar ← → seek; anywhere else in the player they still step.
  if (e.target instanceof Element && e.target.closest('.vjs-progress-control')) return
  if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1) }
  if (e.key === 'ArrowRight') { e.preventDefault(); step(1) }
}
const strip = ref<HTMLElement | null>(null)
watch([index, isOpen], () => nextTick(() => {
  strip.value?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' })
}))

// ---- text ----
const when = computed(() => {
  if (!info.value) return null
  return { date: fmtLongDate(localDateOf(info.value.takenAt)), time: fmtClock(info.value.takenAt) }
})
const size = computed(() => {
  const i = info.value
  if (!i) return null
  const parts = [i.width && i.height ? `${i.width} × ${i.height}` : null, i.sizeBytes ? fmtBytes(i.sizeBytes) : null].filter(Boolean)
  return parts.length ? parts.join(' · ') : null
})
const title = computed(() => (many.value ? `${index.value + 1} of ${ids.value.length}` : isVideo.value ? 'Video' : 'Photo'))
</script>

<template>
  <UiDialog :open="isOpen" @update:open="(o: boolean) => { if (!o) close() }">
    <UiDialogContent
      :show-close-button="false"
      class="media-viewer top-0 left-0 flex h-dvh w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 p-0 sm:max-w-none"
      @keydown="onKey"
    >
      <header class="mv-bar flex items-center gap-2 border-b bg-background px-3">
        <UiDialogTitle class="text-sm font-medium">{{ title }}</UiDialogTitle>
        <UiDialogDescription class="truncate text-sm text-muted-foreground">
          <template v-if="when">{{ when.date }} · {{ when.time }}</template>
        </UiDialogDescription>
        <div class="ml-auto flex items-center gap-1">
          <UiButton v-if="immichLink" as="a" :href="immichLink" target="_blank" rel="noopener noreferrer" variant="outline" size="sm" class="mv-btn">
            <ExternalLink aria-hidden="true" /> <span class="mv-immich-label">Open in Immich</span>
          </UiButton>
          <UiButton variant="ghost" size="icon" class="mv-btn" :aria-pressed="showInfo" :aria-label="showInfo ? 'Hide details' : 'Show details'" @click="showInfo = !showInfo">
            <Info aria-hidden="true" />
          </UiButton>
          <UiDialogClose as-child>
            <UiButton variant="ghost" size="icon" class="mv-btn" aria-label="Close"><X aria-hidden="true" /></UiButton>
          </UiDialogClose>
        </div>
      </header>

      <div class="relative flex min-h-0 flex-1">
        <div class="mv-stage relative grid min-w-0 flex-1 place-items-center">
          <template v-if="current">
            <MediaVideoPlayer
              v-if="isVideo" v-show="mediaState !== 'failed'" :key="`v-${current}`" :src="video(current)" :poster="preview(current)" :label="info?.fileName || 'Video'"
              @loaded="mediaState = 'ready'" @error="mediaState = 'failed'"
            />
            <img v-else v-show="mediaState !== 'failed'" :key="`i-${current}`" class="mv-media" :src="preview(current)" :alt="info?.fileName || 'Photo'" @load="mediaState = 'ready'" @error="mediaState = 'failed'">
          </template>
          <LoaderCircle v-if="mediaState === 'loading'" class="mv-spin pointer-events-none absolute size-8 animate-spin" aria-hidden="true" />
          <p v-if="mediaState === 'failed'" class="mv-failed absolute" role="alert">
            Couldn't load this {{ isVideo ? 'video' : 'photo' }}{{ infoError ? `: ${infoError}` : '' }}.
          </p>
          <UiButton v-if="many && index > 0" variant="secondary" size="icon" class="mv-arrow left-3" aria-label="Previous" @click="step(-1)"><ChevronLeft aria-hidden="true" /></UiButton>
          <UiButton v-if="many && index < ids.length - 1" variant="secondary" size="icon" class="mv-arrow right-3" aria-label="Next" @click="step(1)"><ChevronRight aria-hidden="true" /></UiButton>
        </div>

        <aside v-if="showInfo" class="mv-info border-l bg-card" aria-label="Details">
          <UiScrollArea class="h-full">
            <div class="flex flex-col gap-4 p-5">
              <p v-if="infoError" class="text-sm text-destructive" role="alert">Couldn't load the details: {{ infoError }}</p>
              <p v-else-if="!info" class="text-sm text-muted-foreground">Loading details…</p>
              <dl v-else class="mv-kv">
                <template v-if="when"><dt>Taken</dt><dd>{{ when.date }}<br>{{ when.time }}</dd></template>
                <template v-if="info.durationSec"><dt>Length</dt><dd>{{ fmtDuration(info.durationSec) }}</dd></template>
                <template v-if="info.place"><dt>Place</dt><dd>{{ info.place }}</dd></template>
                <template v-if="info.camera"><dt>Camera</dt><dd>{{ info.camera }}</dd></template>
                <template v-if="info.lens"><dt>Lens</dt><dd>{{ info.lens }}</dd></template>
                <template v-if="info.exposure"><dt>Exposure</dt><dd>{{ info.exposure }}</dd></template>
                <template v-if="size"><dt>Size</dt><dd>{{ size }}</dd></template>
                <template v-if="info.people.length"><dt>People</dt><dd>{{ info.people.map(p => p.name).join(', ') }}</dd></template>
                <template v-if="info.fileName"><dt>File</dt><dd class="break-all">{{ info.fileName }}</dd></template>
              </dl>
            </div>
          </UiScrollArea>
        </aside>
      </div>

      <nav v-if="many" ref="strip" class="mv-strip flex gap-1.5 overflow-x-auto border-t bg-background px-3 py-2" aria-label="Photos in this set">
        <button
          v-for="(id, i) in ids" :key="id" type="button" data-slot="media-strip-item" class="mv-thumb"
          :aria-current="i === index" :aria-label="`${videoLength(id) !== undefined ? 'Video' : 'Photo'} ${i + 1} of ${ids.length}`" @click="show(i)"
        >
          <ImgTile :src="thumb(id)" />
          <span v-if="videoLength(id) !== undefined" class="video-badge" aria-hidden="true"><Play :size="10" fill="currentColor" />{{ videoLength(id) ? fmtDuration(videoLength(id)!) : '' }}</span>
        </button>
      </nav>
    </UiDialogContent>
  </UiDialog>
</template>

<style>
/* Not scoped: the dialog is teleported to <body>. Class names are the viewer's own (mv-…). */
.media-viewer { background: var(--bg); }
.mv-bar { min-height: 56px; }
.mv-stage { background: #0b0c10; }
/* fills the stage (a percentage max-height inside an auto-sized grid row collapsed the picture) */
.mv-media { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; display: block; }
.mv-spin { color: rgb(255 255 255 / 70%); }
.mv-failed { margin: 0; padding: 0 72px; max-width: 520px; text-align: center; color: rgb(255 255 255 / 85%); font-size: 14px; }
.mv-arrow { position: absolute; top: 50%; transform: translateY(-50%); border-radius: 999px; opacity: .9; }
.mv-info { width: 320px; flex: none; min-height: 0; }
.mv-kv { margin: 0; display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 10px 16px; font-size: 14px; }
.mv-kv dt { color: var(--text-muted); }
.mv-kv dd { margin: 0; overflow-wrap: anywhere; }
.mv-strip { flex: none; scrollbar-width: thin; padding-bottom: max(8px, env(safe-area-inset-bottom)); }
.mv-thumb { position: relative; flex: none; width: 64px; height: 64px; padding: 0; border: 2px solid transparent; border-radius: 8px; background: none; cursor: pointer; opacity: .7; }
.mv-thumb:hover { opacity: 1; }
.mv-thumb[aria-current='true'] { border-color: var(--brand); opacity: 1; }
/* phones: the details slide over the bottom of the picture; 44px targets */
@media (max-width: 859.98px) {
  .mv-info { position: absolute; left: 0; right: 0; bottom: 0; width: auto; max-height: 55%; border-left: 0; border-top: 1px solid var(--line); }
  .mv-btn, .mv-arrow { min-width: 44px; min-height: 44px; }
  .mv-immich-label { display: none; }
  .mv-thumb { width: 56px; height: 56px; }
}
</style>
