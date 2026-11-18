<script setup lang="ts">
/** URL + API key for a self-hosted source (Jellyfin, Immich, Kavita). The server checks the key before saving it. */
const props = defineProps<{
  source: 'jellyfin' | 'immich' | 'kavita'
  title: string
  defaultUrl: string
  configured: boolean
  baseUrl: string | null
  /** Extra fields saved alongside the URL and key (Jellyfin's user). */
  extra?: Record<string, string>
}>()
const emit = defineEmits<{ message: [text: string]; changed: [] }>()

const form = reactive({ baseUrl: props.baseUrl ?? props.defaultUrl, apiKey: '' })
const busy = ref(false)
const errorOf = (e: unknown) => (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? String(e)

async function save() {
  busy.value = true
  try {
    await $fetch(`/api/sources/${props.source}`, { method: 'PUT', body: { ...form, ...props.extra } })
    form.apiKey = ''
    emit('message', `${props.title} connected`)
    emit('changed')
  } catch (e) { emit('message', errorOf(e)) } finally { busy.value = false }
}

async function disconnect() {
  try {
    await $fetch(`/api/sources/${props.source}`, { method: 'PUT', body: { remove: true } })
    emit('message', `${props.title} disconnected`)
    emit('changed')
  } catch (e) { emit('message', errorOf(e)) }
}
</script>

<template>
  <section>
    <h2>{{ title }}</h2>
    <p class="muted">
      <span :class="configured ? 'good' : ''">{{ configured ? 'Connected' : 'Not connected' }}</span>.
      <slot name="help" />
    </p>
    <form class="row" @submit.prevent="save">
      <input v-model="form.baseUrl" type="url" :placeholder="defaultUrl" required style="min-width: 220px">
      <input v-model="form.apiKey" type="password" :placeholder="configured ? 'New API key (to replace)' : 'API key'" autocomplete="off" required style="min-width: 240px">
      <button type="submit" :disabled="busy">{{ busy ? 'Checking…' : 'Save' }}</button>
      <button v-if="configured" type="button" class="ghost" @click="disconnect">Disconnect</button>
    </form>
    <slot />
  </section>
</template>
