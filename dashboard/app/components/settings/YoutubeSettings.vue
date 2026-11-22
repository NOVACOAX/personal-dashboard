<script setup lang="ts">
// The YouTube Data API key, used to look up video lengths and categories.
const props = defineProps<{ keySet: boolean }>()
const emit = defineEmits<{ changed: [] }>()

const apiKey = ref('')
const saving = ref(false)
async function saveKey() {
  saving.value = true
  try {
    await $fetch('/api/sources/youtube', { method: 'PUT', body: { apiKey: apiKey.value } })
    apiKey.value = ''
    notify('ok', 'YouTube key saved; song lengths are looked up each hour')
    emit('changed')
  } catch (e) { notify('error', errorText(e)) } finally { saving.value = false }
}
</script>

<template>
  <div class="st-block">
    <p class="st-help">Turn on YouTube Data API v3 in your Google Cloud project, create an API key limited to it, and paste it here.</p>
    <form class="st-form" @submit.prevent="saveKey">
      <div class="st-field">
        <UiLabel for="youtube-key">API key (for video lengths)</UiLabel>
        <UiInput id="youtube-key" v-model="apiKey" type="password" :placeholder="props.keySet ? '•••••••• (saved)' : 'YouTube Data API key'" autocomplete="off" />
      </div>
      <UiButton type="submit" :disabled="saving || apiKey.trim().length < 10">Save key</UiButton>
    </form>
    <p v-if="!props.keySet" class="st-help">Until a key is added, YouTube plays count as plays but add no listening time.</p>
  </div>
</template>
