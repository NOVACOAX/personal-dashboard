<script setup lang="ts">
defineProps<{ backfill: { done: boolean; oldest: string | null } }>()
const emit = defineEmits<{ changed: [] }>()
const wakaKey = ref('')
async function save() {
  try {
    await $fetch('/api/sources/wakatime', { method: 'PUT', body: { apiKey: wakaKey.value } })
    wakaKey.value = ''
    notify('ok', 'WakaTime token saved')
    emit('changed')
  } catch (e) { notify('error', errorText(e)) }
}
</script>

<template>
  <div class="st-block">
    <p class="st-help">History backfill: {{ backfill.done ? 'done' : 'in progress' }}<template v-if="backfill.oldest">, back to {{ backfill.oldest }}</template>.</p>
    <form class="st-form" @submit.prevent="save">
      <div class="st-field">
        <UiLabel for="wakatime-key">Personal token</UiLabel>
        <UiInput id="wakatime-key" v-model="wakaKey" type="password" placeholder="WakaTime personal token" autocomplete="off" required />
      </div>
      <UiButton type="submit">Save token</UiButton>
    </form>
    <p class="st-help">
      Get it at <code>wakatime.com/oauth</code> (your personal OAuth token, not the plugin API key).
      If it asks for scopes, allow <code>read_summaries</code>, <code>read_stats</code> and <code>read_heartbeats</code>; durations need the last one.
    </p>
  </div>
</template>
