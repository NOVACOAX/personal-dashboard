<script setup lang="ts">
const props = defineProps<{ files: string[]; file: string | null }>()
const emit = defineEmits<{ message: [text: string]; changed: [] }>()
const chosen = ref(props.file ?? props.files[0] ?? '')
const errorOf = (e: unknown) => (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? String(e)

async function save() {
  try {
    await $fetch('/api/sources/opengym', { method: 'PUT', body: { file: chosen.value } })
    emit('message', 'openGym profile saved')
    emit('changed')
  } catch (e) { emit('message', errorOf(e)) }
}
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
  </section>
</template>
