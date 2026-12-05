<script setup lang="ts">
import { ChevronLeft } from 'lucide-vue-next'
import type { ContactFieldKey, ContactHit, LinkAnswer, LinkField, LinkPreview, Profile } from '~/utils/people'

// Link to a contact (people redesign §4): pick the contact, then choose per clashing field which side to keep
// (photo defaults to the profile's, everything else to the contact's; lists can keep both). Google and Immich change
// only when their tick is on; both start off.
type Keep = 'profile' | 'contact' | 'both'
const props = defineProps<{ profile: Profile }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ linked: [] }>()

const contact = ref<ContactHit | null>(null)
const preview = ref<LinkPreview | null>(null)
const failed = ref<string | null>(null)
const keep = ref<Partial<Record<LinkField, Keep>>>({})
const writeToGoogle = ref(false)
const renameInImmich = ref(false)
const busy = ref(false)
// Opening starts afresh, and closing drops any preview still on its way, so a reopen never shows a stale one.
watch(open, () => back())
let asked = 0

function back() {
  asked++
  busy.value = false
  contact.value = null
  preview.value = null
  failed.value = null
}
async function pick(h: ContactHit) {
  const ask = ++asked
  contact.value = h
  failed.value = null
  busy.value = true
  try {
    const p = await $fetch<LinkPreview>(`/api/persons/${props.profile.id}/link-preview`, { query: { contact: h.resourceName } })
    if (ask !== asked) return
    preview.value = p
    keep.value = Object.fromEntries(p.rows.map(r => [r.field, r.field === 'photo' ? 'profile' : 'contact']))
    writeToGoogle.value = false
    renameInImmich.value = false
  } catch (e) { if (ask === asked) failed.value = errorText(e) } finally { if (ask === asked) busy.value = false }
}

const LABEL: Record<LinkField, string> = { name: 'Name', photo: 'Photo', phone: 'Phone', email: 'Email', address: 'Address', birthday: 'Birthday', notes: 'Notes' }
const PLURAL: Partial<Record<LinkField, string>> = { phone: 'numbers', email: 'emails', address: 'addresses' }
const words = (fs: LinkField[]) => fs.map(f => LABEL[f].toLowerCase()).join(', ')
const show = (f: LinkField, v: unknown) => (f === 'name' ? String(v) : fieldText(f as ContactFieldKey, v as never))
const keptName = computed(() => {
  const row = preview.value?.rows.find(r => r.field === 'name')
  return row && keep.value.name === 'contact' ? String(row.contact) : props.profile.name
})
const canRename = computed(() => preview.value?.immichName != null && keptName.value.trim() !== preview.value.immichName)
const keptHere = computed(() => (Object.keys(keep.value) as LinkField[]).filter(f => keep.value[f] !== 'contact'))
const fromPeople = computed(() => keptHere.value.length > 0)
const setBoth = (f: LinkField, on: boolean) => { keep.value[f] = on ? 'both' : 'contact' }

async function link() {
  if (!contact.value) return
  busy.value = true
  try {
    const r = await $fetch<LinkAnswer>(`/api/persons/${props.profile.id}/link`, {
      method: 'POST',
      body: { contact: contact.value.resourceName, keep: keep.value, writeToGoogle: writeToGoogle.value, renameInImmich: canRename.value && renameInImmich.value },
    })
    const t = linkResultText(props.profile.name, r)
    notify(t.kind, t.text)
    open.value = false
    emit('linked')
  } catch (e) { notify('error', errorText(e)) } finally { busy.value = false }
}
</script>

<template>
  <UiDialog v-model:open="open">
    <UiDialogContent class="ld max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[720px]">
      <UiDialogHeader>
        <UiDialogTitle>{{ preview ? 'Choose what to keep' : 'Link to a contact' }}</UiDialogTitle>
        <UiDialogDescription v-if="!preview">Find {{ profile.name }} in your Google contacts.</UiDialogDescription>
        <UiDialogDescription v-else-if="preview.rows.length">{{ profile.name }} on People and the Google contact disagree on these. Everything else comes over by itself.</UiDialogDescription>
        <UiDialogDescription v-else>Nothing to choose: the two agree.</UiDialogDescription>
      </UiDialogHeader>

      <template v-if="!preview">
        <PeopleContactSearch label="Search your contacts" purpose="link" :busy="busy" @pick="pick" />
        <p v-if="failed" class="m-0 text-[13px] text-destructive" role="alert">{{ failed }}</p>
      </template>

      <template v-else>
        <div v-if="preview.rows.length" class="cmp" role="group" aria-label="What to keep">
          <div class="h" /><div class="h">On People</div><div class="h">Google contact</div>
          <template v-for="r in preview.rows" :key="r.field">
            <div class="lab">{{ LABEL[r.field] }}</div>
            <label v-for="side in (['profile', 'contact'] as const)" :key="side" class="opt" :class="{ on: keep[r.field] === side }">
              <input v-model="keep[r.field]" type="radio" :name="`keep-${r.field}`" :value="side" :aria-label="`${LABEL[r.field]}: keep ${side === 'profile' ? 'On People' : 'Google contact'}`">
              <span v-if="r.field === 'photo'" class="oimg"><ImgTile :src="String(side === 'profile' ? r.profile : r.contact)" /></span>
              <span class="v">{{ r.field === 'photo' ? linkPhotoLabel(String(side === 'profile' ? r.profile : r.contact)) : show(r.field, side === 'profile' ? r.profile : r.contact) }}</span>
            </label>
            <div v-if="r.canBoth" class="both">
              <label><UiCheckbox :aria-label="`Keep both ${PLURAL[r.field]}`" :model-value="keep[r.field] === 'both'" @update:model-value="setBoth(r.field, $event === true)" /> Keep both {{ PLURAL[r.field] }}</label>
            </div>
          </template>
        </div>
        <ul class="notes">
          <li v-if="preview.comes.length">Coming over from the contact, nothing to choose: {{ words(preview.comes) }}.</li>
          <li v-if="preview.stays.length">Stays on People only: {{ words(preview.stays) }}.</li>
          <li v-if="preview.fillIns.length">Also comes over from its profile: {{ preview.fillIns.join(', ') }}.</li>
        </ul>
        <label v-if="fromPeople" class="check">
          <UiCheckbox v-model="writeToGoogle" :aria-label="`Also write what I kept from People into the Google contact: ${words(keptHere)}`" />
          <span>Also write what I kept from People into the Google contact: {{ words(keptHere) }}<br><small>Off: Google stays as it is, and the profile marks what differs.</small></span>
        </label>
        <label v-if="canRename" class="check">
          <UiCheckbox v-model="renameInImmich" :aria-label="`Also rename the face in Immich to ${keptName}`" />
          <span>Also rename the face in Immich to “{{ keptName }}”</span>
        </label>
      </template>

      <UiDialogFooter class="foot">
        <UiButton v-if="preview" type="button" variant="ghost" class="mr-auto" @click="back"><ChevronLeft aria-hidden="true" />Back</UiButton>
        <UiButton type="button" variant="ghost" @click="open = false">Cancel</UiButton>
        <UiButton v-if="preview" type="button" :disabled="busy" @click="link">{{ busy ? 'Linking…' : 'Link' }}</UiButton>
      </UiDialogFooter>
    </UiDialogContent>
  </UiDialog>
</template>

<style scoped>
.cmp { display: grid; grid-template-columns: 90px minmax(0, 1fr) minmax(0, 1fr); border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
.cmp > * { padding: 6px 12px; display: flex; align-items: center; gap: 8px; min-width: 0; }
.cmp > .h { padding: 8px 12px; background: var(--panel2); font-size: 12px; color: var(--text-muted); font-weight: 500; }
.lab { color: var(--text-muted); font-size: 13px; }
.opt { margin: 4px; padding: 6px 10px; border: 1px solid var(--line); border-radius: 8px; cursor: pointer; font-size: 13.5px; }
.opt.on { border-color: var(--brand); background: color-mix(in oklab, var(--brand) 10%, transparent); }
.opt input { accent-color: var(--brand); margin: 0; flex: none; }
.oimg { width: 44px; height: 44px; border-radius: 22%; overflow: hidden; flex: none; }
.oimg :deep(.imgtile) { border: 0; border-radius: 0; }
.opt .v { min-width: 0; overflow-wrap: anywhere; }
.both { grid-column: 2 / -1; padding-top: 0; }
.both label { display: inline-flex; gap: 8px; align-items: center; font-size: 13px; color: var(--soft); cursor: pointer; min-height: 32px; }
.notes { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; font-size: 13px; color: var(--text-muted); }
.check { display: flex; gap: 10px; align-items: flex-start; font-size: 13.5px; cursor: pointer; }
.check small { color: var(--text-muted); font-size: 12.5px; }
.check :deep(button) { margin-top: 2px; }
.foot { gap: 8px; position: sticky; bottom: -1.5rem; margin: 0 -1.5rem -1.5rem; padding: 12px 1.5rem 1.5rem; background: var(--background); border-top: 1px solid var(--line); z-index: 1; }
@media (max-width: 859.98px) {
  .cmp { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .cmp > .h:first-child { display: none; }
  .lab { grid-column: 1 / -1; padding: 10px 12px 0; }
  .opt { flex-direction: column; align-items: flex-start; }
  .both { grid-column: 1 / -1; }
  .both label, .check { min-height: 44px; }
}
</style>
