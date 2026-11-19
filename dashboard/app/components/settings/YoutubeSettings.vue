<script setup lang="ts">
type Result = { plays: number; skipped: number; files: number }
const props = defineProps<{ keySet: boolean }>()
const emit = defineEmits<{ message: [text: string]; changed: [] }>()
const errorOf = (e: unknown) => (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? String(e)

const apiKey = ref('')
const saving = ref(false)
async function saveKey(value: string | null) {
  saving.value = true
  try {
    await $fetch('/api/sources/youtube', { method: 'PUT', body: { apiKey: value } })
    apiKey.value = ''
    emit('message', value ? 'YouTube key saved; song lengths are looked up each hour' : 'YouTube key removed')
    emit('changed')
  } catch (e) { emit('message', errorOf(e)) } finally { saving.value = false }
}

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
    emit('message', 'Upload received; importing in the background…')
    for (;;) {
      await new Promise(r => setTimeout(r, 2000))
      const s = await $fetch<{ state: string; result?: Result; error?: string }>('/api/imports/youtube/status')
      if (s.state === 'done') {
        result.value = s.result ?? null
        emit('message', 'YouTube Music import finished')
        emit('changed')
        break
      }
      if (s.state === 'failed') {
        emit('message', `YouTube Music import failed: ${s.error}`)
        break
      }
    }
  } catch (e) { emit('message', errorOf(e)) } finally { uploading.value = false }
}
</script>

<template>
  <section>
    <h2>YouTube Music</h2>
    <h3>API key (for song lengths)</h3>
    <p class="muted">Turn on YouTube Data API v3 in your Google Cloud project, create an API key limited to it, and paste it here.</p>
    <form class="row" @submit.prevent="saveKey(apiKey)">
      <input v-model="apiKey" type="password" :placeholder="props.keySet ? '•••••••• (saved)' : 'YouTube Data API key'" autocomplete="off" style="min-width: 280px">
      <button type="submit" :disabled="saving || apiKey.trim().length < 10">Save key</button>
      <button v-if="props.keySet" type="button" :disabled="saving" @click="saveKey(null)">Remove</button>
    </form>
    <p v-if="!props.keySet" class="muted">Until a key is added, YouTube plays count as plays but add no listening time.</p>

    <h3>Import Google Takeout history</h3>
    <p class="muted">
      At takeout.google.com choose only "YouTube and YouTube Music", set the history format to <strong>JSON</strong>, and upload the .zip
      (or the <code>watch-history.json</code> inside it). Only YouTube Music plays are kept. Re-uploading is safe.
    </p>
    <div class="row">
      <input type="file" accept=".json,.zip" @change="files = ($event.target as HTMLInputElement).files">
      <button :disabled="uploading" @click="upload">{{ uploading ? 'Importing…' : 'Import' }}</button>
    </div>
    <p v-if="result" class="muted">{{ result.plays }} new plays from {{ result.files }} file(s); {{ result.skipped }} other entries skipped.</p>
  </section>
</template>
