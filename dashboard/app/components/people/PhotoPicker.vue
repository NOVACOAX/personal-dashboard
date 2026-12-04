<script setup lang="ts">
import { Check } from 'lucide-vue-next'
import type { EditAnswer, Profile } from '~/utils/people'

// Change photo (spec §6.2): pick their Immich face crop or one of the recent photos with them. Nothing is uploaded:
// the pick becomes their face across the dashboard, and goes to Google only with Also update in Contacts ticked.
const props = defineProps<{ profile: Profile; sendDefault: boolean }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ changed: [] }>()

type Pick = { kind: 'immich-person' | 'immich-asset'; id: string }
const choices = computed<{ pick: Pick; src: string; label: string }[]>(() => [
  ...(props.profile.immichId ? [{ pick: { kind: 'immich-person' as const, id: props.profile.immichId }, src: `/api/images/immich-person/${props.profile.immichId}`, label: 'Their face in Immich' }] : []),
  ...(props.profile.together?.recent ?? []).map((id, i) => ({ pick: { kind: 'immich-asset' as const, id }, src: `/api/photos/${encodeURIComponent(id)}/thumbnail`, label: `Recent photo ${i + 1}` })),
])
const chosen = ref<Pick | null>(null)
const send = ref(false)
const busy = ref(false)
const canSend = computed(() => props.profile.links.contact === 'linked')
watch(open, (o) => { if (o) { chosen.value = props.profile.photo; send.value = props.sendDefault } }, { immediate: true })
const same = (a: Pick | null, b: Pick | null) => a?.kind === b?.kind && a?.id === b?.id

async function save() {
  busy.value = true
  try {
    const a = await $fetch<EditAnswer>(`/api/persons/${props.profile.id}/fields`, {
      method: 'PATCH', body: { field: 'photo', value: chosen.value, ...(canSend.value ? { sendToContacts: send.value } : {}) },
    })
    notify(a.contacts === 'failed' ? 'error' : 'ok', a.contacts === 'failed' ? "Saved here. Couldn't update Contacts, so it's marked Not sent to Contacts." : a.contacts === 'sent' ? 'Photo changed, and updated in Contacts' : 'Photo changed')
    open.value = false
    emit('changed')
  } catch (e) { notify('error', errorText(e)) } finally { busy.value = false }
}
</script>

<template>
  <UiDialog v-model:open="open">
    <UiDialogContent class="sm:max-w-[520px]">
      <UiDialogHeader>
        <UiDialogTitle>Change photo</UiDialogTitle>
        <UiDialogDescription>Pick their face from Immich or a recent photo with them.</UiDialogDescription>
      </UiDialogHeader>
      <p v-if="!choices.length" class="m-0 text-[13px] text-muted-foreground">
        No faces or photos of them in Immich yet. Name their face in Immich to have photos to pick from.
      </p>
      <div v-else class="pp-grid" role="radiogroup" aria-label="Photo">
        <button
          v-for="c in choices" :key="`${c.pick.kind}:${c.pick.id}`" type="button" role="radio" class="pp-tile"
          :class="{ on: same(chosen, c.pick), face: c.pick.kind === 'immich-person' }" :aria-checked="same(chosen, c.pick)" :aria-label="c.label"
          @click="chosen = c.pick"
        >
          <img :src="c.src" alt="" loading="lazy">
          <span v-if="same(chosen, c.pick)" class="pp-on" aria-hidden="true"><Check :size="14" /></span>
        </button>
      </div>
      <UiButton v-if="profile.photo" type="button" variant="ghost" size="sm" class="self-start" @click="chosen = null">Use the usual face</UiButton>
      <label v-if="canSend" class="pp-check"><UiCheckbox v-model="send" /> Also update in Contacts</label>
      <UiDialogFooter class="gap-2">
        <UiButton type="button" variant="ghost" @click="open = false">Cancel</UiButton>
        <UiButton type="button" :disabled="busy || same(chosen, profile.photo)" @click="save">Save</UiButton>
      </UiDialogFooter>
    </UiDialogContent>
  </UiDialog>
</template>

<style scoped>
.pp-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); grid-auto-rows: max-content; gap: 6px; max-height: 50vh; overflow-y: auto; padding: 2px; }
.pp-tile { position: relative; aspect-ratio: 1; min-height: 0; padding: 0; border: 2px solid transparent; border-radius: 8px; background: var(--panel2); cursor: pointer; }
.pp-tile.face { border-radius: 50%; }
.pp-tile img { width: 100%; height: 100%; object-fit: cover; display: block; border-radius: 6px; }
.pp-tile.face img { border-radius: 50%; }
.pp-tile.on { border-color: var(--brand); }
.pp-tile:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
.pp-on { position: absolute; right: 4px; bottom: 4px; display: grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; background: var(--brand); color: #fff; }
.pp-check { display: inline-flex; gap: 8px; align-items: center; font-size: 13px; min-height: 36px; cursor: pointer; width: fit-content; }
@media (max-width: 859.98px) {
  .pp-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .pp-check { min-height: 44px; }
}
</style>
