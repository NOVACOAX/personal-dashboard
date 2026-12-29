<script setup lang="ts">
/** Address + API key for a self-hosted source (Jellyfin, Immich, Kavita, Chirp Journal). The server checks the key before saving it. */
const props = defineProps<{
  source: 'jellyfin' | 'immich' | 'kavita' | 'chirp'
  title: string
  defaultUrl: string
  configured: boolean
  baseUrl: string | null
}>()
const emit = defineEmits<{ changed: [] }>()

const form = reactive({ baseUrl: props.baseUrl ?? props.defaultUrl, apiKey: '' })
const busy = ref(false)
const id = (f: string) => `${props.source}-${f}`

async function save() {
  busy.value = true
  try {
    await $fetch(`/api/sources/${props.source}`, { method: 'PUT', body: { ...form } })
    form.apiKey = ''
    notify('ok', `${props.title} connected`)
    emit('changed')
  } catch (e) { notify('error', errorText(e)) } finally { busy.value = false }
}
</script>

<template>
  <div class="st-block">
    <p class="st-help"><slot name="help" /></p>
    <form class="st-form" @submit.prevent="save">
      <div class="st-field">
        <UiLabel :for="id('url')">Address</UiLabel>
        <UiInput :id="id('url')" v-model="form.baseUrl" type="url" :placeholder="defaultUrl" required />
      </div>
      <div class="st-field">
        <UiLabel :for="id('key')">{{ configured ? 'New API key (to replace the saved one)' : 'API key' }}</UiLabel>
        <UiInput :id="id('key')" v-model="form.apiKey" type="password" :placeholder="configured ? '•••••••• (saved)' : 'API key'" autocomplete="off" required />
      </div>
      <UiButton type="submit" :disabled="busy">{{ busy ? 'Checking…' : configured ? 'Save' : 'Connect' }}</UiButton>
    </form>
    <slot />
  </div>
</template>
