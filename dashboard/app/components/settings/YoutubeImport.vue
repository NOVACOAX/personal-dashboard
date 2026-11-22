<script setup lang="ts">
type Result = { entries: number; new: number; files: number }
const emit = defineEmits<{ changed: [] }>()

const files = ref<FileList | null>(null)
const uploading = ref(false)
const result = ref<Result | null>(null)
async function upload() {
  if (!files.value?.length) return
  uploading.value = true
  result.value = null
  try {
    const form = new FormData()
    for (const f of files.value) form.append('files', f, f.name)
    await $fetch('/api/imports/youtube', { method: 'POST', body: form })
    notify('ok', 'Upload received; importing in the background…')
    for (;;) {
      await new Promise(r => setTimeout(r, 2000))
      const s = await $fetch<{ state: string; result?: Result; error?: string }>('/api/imports/youtube/status')
      if (s.state === 'done') {
        result.value = s.result ?? null
        notify('ok', 'YouTube import finished')
        emit('changed')
        break
      }
      if (s.state === 'failed') {
        notify('error', `YouTube import failed: ${s.error}`)
        break
      }
    }
  } catch (e) { notify('error', errorText(e)) } finally { uploading.value = false }
}
</script>

<template>
  <div class="st-block">
    <p class="st-help">
      At takeout.google.com choose only "YouTube and YouTube Music", set the history format to <strong>JSON</strong>, and upload the .zip
      (or the <code>watch-history.json</code> inside it). Every entry is kept: music (YouTube Music, and videos YouTube files under Music) counts as listening, the rest as watching. Re-uploading is safe.
    </p>
    <form class="st-form" @submit.prevent="upload">
      <div class="st-field">
        <UiLabel for="youtube-file">Takeout file</UiLabel>
        <UiInput id="youtube-file" type="file" accept=".json,.zip" @change="files = ($event.target as HTMLInputElement).files" />
      </div>
      <UiButton type="submit" :disabled="uploading || !files?.length">{{ uploading ? 'Importing…' : 'Import' }}</UiButton>
    </form>
    <p v-if="result" class="st-result" role="status">{{ result.entries }} entries, {{ result.new }} new, from {{ result.files }} file(s). Music videos and mixes go to Music, the rest to Watching.</p>
  </div>
</template>
