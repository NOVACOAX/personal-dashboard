<script setup lang="ts">
const props = defineProps<{ files: string[]; file: string | null; webUrl: string | null }>()
const emit = defineEmits<{ changed: [] }>()
const chosen = ref(props.file ?? props.files[0] ?? '')
// Where openGym's own web app is, for Workouts' "Open openGym" link (empty: http://opengym.home).
const web = ref(props.webUrl ?? '')

async function put(done: string) {
  try {
    await $fetch('/api/sources/opengym', { method: 'PUT', body: { file: chosen.value, ...(web.value.trim() ? { webUrl: web.value.trim() } : {}) } })
    notify('ok', done)
    emit('changed')
  } catch (e) { notify('error', errorText(e)) }
}
const save = () => put('openGym profile saved')
const saveWeb = () => put('openGym web address saved')
</script>

<template>
  <section>
    <h2>openGym</h2>
    <p v-if="!files.length" class="muted">No openGym data found. Is openGym installed, with a profile created?</p>
    <p v-else-if="files.length === 1" class="muted"><span class="good">Connected</span>: workouts and weigh-ins are read straight from openGym (profile <code>{{ files[0] }}</code>).</p>
    <form v-else class="row" @submit.prevent="save">
      <label>Your openGym profile
        <select v-model="chosen"><option v-for="f in files" :key="f" :value="f">{{ f }}</option></select>
      </label>
      <button type="submit" :disabled="chosen === file">Use this profile</button>
    </form>
    <form v-if="files.length && chosen" class="row" @submit.prevent="saveWeb">
      <label>Web address
        <input v-model="web" type="url" placeholder="http://opengym.home" maxlength="300">
      </label>
      <button type="submit" :disabled="web.trim() === (webUrl ?? '')">Save address</button>
    </form>
  </section>
</template>
