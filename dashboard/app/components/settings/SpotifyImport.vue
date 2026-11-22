<script setup lang="ts">
type ImportResult = { files: { filename: string; status: string; plays?: { saved: number; replaced: number }; skippedRows?: number }[] }

const files = ref<FileList | null>(null)
const uploading = ref(false)
const result = ref<ImportResult | null>(null)
async function upload() {
  if (!files.value?.length) return
  uploading.value = true
  try {
    const form = new FormData()
    for (const f of files.value) form.append('files', f, f.name)
    await $fetch('/api/imports/spotify', { method: 'POST', body: form })
    notify('ok', 'Upload received; importing in the background…')
    // The import keeps running on the server even if this page is closed.
    for (;;) {
      await new Promise(r => setTimeout(r, 2000))
      const s = await $fetch<{ state: string; result?: ImportResult; error?: string }>('/api/imports/spotify/status')
      if (s.state === 'done') {
        result.value = s.result ?? null
        notify('ok', 'Spotify import finished')
        break
      }
      if (s.state === 'failed') {
        notify('error', `Spotify import failed: ${s.error}`)
        break
      }
    }
  } catch (e) { notify('error', errorText(e)) } finally { uploading.value = false }
}
</script>

<template>
  <div class="st-block">
    <p class="st-help">Upload the .zip Spotify sent you, or the JSON files inside it (Extended streaming history and Account data). Re-uploading is safe.</p>
    <form class="st-form" @submit.prevent="upload">
      <div class="st-field">
        <UiLabel for="spotify-files">Data export files</UiLabel>
        <UiInput id="spotify-files" type="file" multiple accept=".json,.zip" @change="files = ($event.target as HTMLInputElement).files" />
      </div>
      <UiButton type="submit" :disabled="uploading || !files?.length">{{ uploading ? 'Importing…' : 'Import' }}</UiButton>
    </form>
    <div v-if="result" class="st-table-wrap">
      <UiTable>
        <UiTableHeader>
          <UiTableRow><UiTableHead>File</UiTableHead><UiTableHead>Result</UiTableHead><UiTableHead class="text-right">New plays</UiTableHead><UiTableHead class="text-right">Replaced</UiTableHead><UiTableHead class="text-right">Skipped rows</UiTableHead></UiTableRow>
        </UiTableHeader>
        <UiTableBody>
          <UiTableRow v-for="f in result.files" :key="f.filename">
            <UiTableCell class="st-wrap">{{ f.filename }}</UiTableCell><UiTableCell>{{ f.status }}</UiTableCell>
            <UiTableCell class="text-right">{{ f.plays?.saved ?? '' }}</UiTableCell><UiTableCell class="text-right">{{ f.plays?.replaced ?? '' }}</UiTableCell><UiTableCell class="text-right">{{ f.skippedRows ?? '' }}</UiTableCell>
          </UiTableRow>
        </UiTableBody>
      </UiTable>
    </div>
  </div>
</template>
