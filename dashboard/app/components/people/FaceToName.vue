<script setup lang="ts">
import type { ContactHit, InboxFace } from '~/utils/people'

// One unnamed face group: its crop and photo count, and a name to give it, or a contact to attach it to.
const props = defineProps<{ face: InboxFace }>()
const emit = defineEmits<{ done: [id: number] }>()
const name = ref('')
const picking = ref(false)
const busy = ref(false)
const id = useId()

async function create(body: Record<string, string>) {
  busy.value = true
  try {
    const r = await $fetch<{ id: number; immich?: string }>('/api/persons', { method: 'POST', body: { immichId: props.face.immichId, ...body } })
    if (r.immich === 'refused') notify('error', "Saved here. Immich refused the name: its key can't rename people")
    else if (r.immich === 'failed') notify('error', "Saved here. Couldn't reach Immich to name the face")
    else notify('ok', 'Named')
    emit('done', r.id)
  } catch (e) { notify('error', errorText(e)) } finally { busy.value = false }
}
const save = () => { if (name.value.trim()) void create({ name: name.value.trim() }) }
const pick = (h: ContactHit) => create({ contact: h.resourceName })
</script>

<template>
  <div class="face">
    <div class="top">
      <img :src="`/api/images/immich-person/${face.immichId}`" alt="" loading="lazy">
      <span class="n">{{ face.photos }} photos</span>
    </div>
    <form class="name" @submit.prevent="save">
      <UiLabel :for="id" class="sr-only">Name</UiLabel>
      <UiInput :id="id" v-model="name" placeholder="Name" autocomplete="off" />
      <UiButton type="submit" size="sm" :disabled="busy || !name.trim()">Save</UiButton>
    </form>
    <UiButton v-if="!picking" variant="link" size="sm" class="self-start px-0" @click="picking = true">Or pick a contact</UiButton>
    <PeopleContactSearch v-else label="Search contacts" :busy="busy" @pick="pick" />
  </div>
</template>

<style scoped>
.face { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--line); border-radius: 10px; min-width: 0; }
.top { display: flex; align-items: center; gap: 10px; }
.top img { width: 56px; height: 56px; border-radius: 50%; object-fit: cover; background: var(--panel2); flex: none; }
.n { color: var(--text-muted); font-size: 13px; }
.name { display: flex; gap: 6px; }
</style>
