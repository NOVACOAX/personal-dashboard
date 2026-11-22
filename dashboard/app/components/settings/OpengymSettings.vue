<script setup lang="ts">
const props = defineProps<{ files: string[]; file: string | null; webUrl: string | null; disabled: boolean }>()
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
const save = () => put(props.disabled ? 'openGym connected' : 'openGym profile saved')
const saveWeb = () => put('openGym web address saved')
</script>

<template>
  <div class="st-block">
    <p v-if="!files.length" class="st-help">No openGym data found. Is openGym installed, with a profile created?</p>
    <p v-else-if="files.length === 1 && !disabled" class="st-help">Workouts and weigh-ins are read straight from openGym (profile <code>{{ files[0] }}</code>).</p>
    <form v-if="files.length && (files.length > 1 || disabled)" class="st-form" @submit.prevent="save">
      <div class="st-field">
        <UiLabel for="opengym-profile">Your openGym profile</UiLabel>
        <UiNativeSelect id="opengym-profile" v-model="chosen" class="w-full">
          <UiNativeSelectOption v-for="f in files" :key="f" :value="f">{{ f }}</UiNativeSelectOption>
        </UiNativeSelect>
      </div>
      <UiButton type="submit" :variant="disabled ? 'default' : 'outline'" :disabled="!disabled && chosen === file">{{ disabled ? 'Connect' : 'Use this profile' }}</UiButton>
    </form>
    <form v-if="files.length && chosen && !disabled" class="st-form" @submit.prevent="saveWeb">
      <div class="st-field">
        <UiLabel for="opengym-web">Web address</UiLabel>
        <UiInput id="opengym-web" v-model="web" type="url" placeholder="http://opengym.home" maxlength="300" />
      </div>
      <UiButton type="submit" variant="outline" :disabled="web.trim() === (webUrl ?? '')">Save address</UiButton>
    </form>
    <p v-if="files.length && !disabled" class="st-help">Workouts' "Open openGym" link goes here.</p>
  </div>
</template>
