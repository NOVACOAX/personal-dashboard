<script setup lang="ts">
import { X } from 'lucide-vue-next'
import { ME_WORDS } from '~~/shared/relations'
import type { Birthday, ContactFieldKey, EditAnswer, Effective } from '~/utils/people'

// One field of a profile (spec §6.2–6.3). Shown: the value with its mark (Edited here / Not sent to Contacts with
// Send again / Contacts says … with Use this). Editing (when the page is in edit mode): the inputs, Also update in
// Contacts (ticked from Settings, hidden without a linked contact), Also rename in Immich for the name, and Save.
// Each field saves on its own: one PATCH per field, so only that field can go to Google.
type Key = ContactFieldKey | 'name' | 'relationToMe' | 'age'
const props = defineProps<{
  personId: number
  field: Key
  label: string
  value: unknown
  effective?: Effective
  editing: boolean
  canSend?: boolean
  sendDefault?: boolean
  immich?: boolean
  hint?: string
  /** The contact's etag when the profile was loaded (a stale one makes Google's write a conflict). */
  etag?: string | null
}>()
const emit = defineEmits<{ changed: [] }>()

const isList = computed(() => props.field === 'phone' || props.field === 'email' || props.field === 'address')
const listKey = computed(() => (props.field === 'address' ? 'formatted' : 'value'))
const contactField = computed(() => ['phone', 'email', 'address', 'birthday', 'notes'].includes(props.field))
const showSend = computed(() => props.canSend && (contactField.value || props.field === 'name'))

type Row = { text: string; type?: string }
const rows = ref<Row[]>([])
const text = ref('')
const bday = ref<{ day: string; month: string; year: string }>({ day: '', month: '', year: '' })
const send = ref(false)
const rename = ref(true)
const conflict = ref('')
const busy = ref(false)

function reset() {
  const v = props.value
  if (isList.value) {
    rows.value = ((v ?? []) as Record<string, string>[]).map(r => ({ text: r[listKey.value] ?? '', ...(r.type ? { type: r.type } : {}) }))
    if (!rows.value.length) rows.value = [{ text: '' }]
  } else if (props.field === 'birthday') {
    const b = v as Birthday | null
    bday.value = { day: b ? String(b.day) : '', month: b ? String(b.month) : '', year: b?.year ? String(b.year) : '' }
  } else {
    text.value = v == null ? '' : String(v)
  }
  send.value = Boolean(props.sendDefault)
  rename.value = true
  started = snapshot()
}
// The form follows the profile only while nothing has been typed: saving another field reloads the profile, and
// that must not wipe what's being typed here. After this field's own save it takes the saved value.
const snapshot = () => JSON.stringify([rows.value, text.value, bday.value, send.value, rename.value])
let started = ''
let saved = false
watch(() => props.editing, () => { conflict.value = ''; reset() }, { immediate: true })
watch(() => [props.value, props.sendDefault] as const, () => {
  if (saved || (!conflict.value && snapshot() === started)) { saved = false; reset() }
}, { deep: true })

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

function draft(): unknown {
  if (isList.value) {
    return rows.value.filter(r => r.text.trim()).map(r => ({ [listKey.value]: r.text.trim(), ...(r.type ? { type: r.type } : {}) }))
  }
  if (props.field === 'birthday') {
    const day = Number(bday.value.day)
    const month = Number(bday.value.month)
    const year = Number(bday.value.year)
    if (!day || !month) return null
    return { day, month, ...(year ? { year } : {}) }
  }
  if (props.field === 'age') return text.value.trim() === '' ? null : { age: Number(text.value) }
  return props.field === 'name' ? text.value.trim() : text.value
}

const dayInvalid = computed(() => props.field === 'birthday' && (bday.value.day !== '' || bday.value.month !== '') && !(Number(bday.value.day) >= 1 && Number(bday.value.day) <= 31 && bday.value.month))
const canSave = computed(() => !busy.value && !dayInvalid.value && !(props.field === 'name' && !text.value.trim()))

function said(a: EditAnswer) {
  if (a.contacts === 'conflict') {
    conflict.value = `Changed in Contacts meanwhile: ${contactField.value ? fieldText(props.field as ContactFieldKey, a.contactNow as never) : String(a.contactNow ?? '')}. Save again?`
    return
  }
  conflict.value = ''
  if (a.contacts === 'failed') notify('error', "Saved here. Couldn't update Contacts, so it's marked Not sent to Contacts.")
  else if (a.immich === 'refused') notify('error', "Saved. Immich refused the name: its key can't rename people.")
  else if (a.immich === 'failed') notify('error', "Saved. Couldn't reach Immich to rename them.")
  else notify('ok', a.contacts === 'sent' ? 'Saved, and updated in Contacts' : 'Saved')
}

async function save() {
  if (!canSave.value) return
  busy.value = true
  try {
    const body: Record<string, unknown> = { field: props.field, value: draft() }
    if (showSend.value) body.sendToContacts = send.value
    if (props.field === 'name' && props.immich) body.renameInImmich = rename.value
    if (props.etag && showSend.value && send.value) body.etag = props.etag
    const a = await $fetch<EditAnswer>(`/api/persons/${props.personId}/fields`, { method: 'PATCH', body })
    said(a)
    saved = a.contacts !== 'conflict'
    emit('changed')
  } catch (e) { notify('error', errorText(e)) } finally { busy.value = false }
}

async function act(path: 'resend' | 'use-contacts') {
  busy.value = true
  try {
    const a = await $fetch<EditAnswer | { ok: true }>(`/api/persons/${props.personId}/fields/${props.field}/${path}`, { method: 'POST' })
    if (path === 'resend') said(a as EditAnswer)
    emit('changed')
  } catch (e) { notify('error', errorText(e)) } finally { busy.value = false }
}

const mark = computed(() => (props.effective ? fieldMark(props.effective) : ''))
const says = computed(() => (props.effective?.contactSays != null && contactField.value ? fieldText(props.field as ContactFieldKey, props.effective.contactSays as never) : ''))
const shown = computed<string[]>(() => {
  const v = props.value
  if (isList.value) return ((v ?? []) as Record<string, string>[]).map(r => r[listKey.value] ?? '').filter(Boolean)
  if (props.field === 'birthday') return v ? [fieldText('birthday', v as Birthday)] : []
  return v == null || v === '' ? [] : [String(v)]
})
const id = useId()
const addLabel = computed(() => ({ phone: 'Add a phone', email: 'Add an email', address: 'Add an address' } as Record<string, string>)[props.field] ?? 'Add')
</script>

<template>
  <div class="fe" :class="{ editing }">
    <div class="fe-label" :id="`${id}-l`">{{ label }}</div>

    <div v-if="!editing" class="fe-val">
      <template v-if="shown.length">
        <span v-for="(s, i) in shown" :key="i" :class="{ notes: field === 'notes' }">{{ s }}</span>
      </template>
      <span v-else class="muted">—</span>
    </div>

    <form v-else class="fe-form" :aria-labelledby="`${id}-l`" @submit.prevent="save">
      <template v-if="isList">
        <div v-for="(r, i) in rows" :key="i" class="fe-row">
          <UiInput
            v-model="r.text" :type="field === 'email' ? 'email' : field === 'phone' ? 'tel' : 'text'"
            :aria-label="`${label} ${i + 1}`" :maxlength="field === 'address' ? 500 : 200"
          />
          <span v-if="r.type" class="fe-type">{{ r.type }}</span>
          <UiButton type="button" variant="ghost" size="icon-sm" :aria-label="`Remove ${label.toLowerCase()} ${i + 1}`" @click="rows.splice(i, 1)"><X /></UiButton>
        </div>
        <UiButton type="button" variant="ghost" size="sm" class="fe-add" @click="rows.push({ text: '' })">+ {{ addLabel }}</UiButton>
      </template>
      <div v-else-if="field === 'birthday'" class="fe-bday">
        <UiInput v-model="bday.day" type="number" min="1" max="31" inputmode="numeric" placeholder="Day" aria-label="Day" class="d" />
        <UiNativeSelect v-model="bday.month" aria-label="Month" class="m">
          <UiNativeSelectOption value="">Month</UiNativeSelectOption>
          <UiNativeSelectOption v-for="(m, i) in MONTHS" :key="m" :value="String(i + 1)">{{ m }}</UiNativeSelectOption>
        </UiNativeSelect>
        <UiInput v-model="bday.year" type="number" min="1800" max="2200" inputmode="numeric" placeholder="Year (if known)" aria-label="Year, if known" class="y" />
        <UiButton v-if="bday.day || bday.month || bday.year" type="button" variant="ghost" size="sm" @click="bday = { day: '', month: '', year: '' }">Clear</UiButton>
      </div>
      <UiTextarea v-else-if="field === 'notes'" v-model="text" :aria-labelledby="`${id}-l`" rows="3" maxlength="5000" />
      <template v-else-if="field === 'relationToMe'">
        <UiInput v-model="text" :list="`${id}-w`" maxlength="40" placeholder="friend, sister, colleague…" :aria-labelledby="`${id}-l`" />
        <datalist :id="`${id}-w`"><option v-for="w in ME_WORDS" :key="w" :value="w" /></datalist>
      </template>
      <UiInput v-else-if="field === 'age'" v-model="text" type="number" min="0" max="130" inputmode="numeric" :aria-labelledby="`${id}-l`" class="fe-age" />
      <UiInput v-else v-model="text" maxlength="120" :aria-labelledby="`${id}-l`" />
      <p v-if="hint" class="fe-hint">{{ hint }}</p>
      <p v-if="dayInvalid" class="fe-err" role="alert">A birthday needs a day and a month.</p>

      <div class="fe-save">
        <label v-if="showSend" class="fe-check"><UiCheckbox v-model="send" /> Also update in Contacts</label>
        <label v-if="field === 'name' && immich" class="fe-check"><UiCheckbox v-model="rename" /> Also rename in Immich</label>
        <UiButton type="submit" size="sm" :disabled="!canSave">{{ conflict ? 'Save again' : 'Save' }}</UiButton>
      </div>
      <p v-if="conflict" class="fe-err" role="alert">{{ conflict }}</p>
    </form>

    <div v-if="mark || says" class="fe-marks">
      <span v-if="mark" class="tag" :class="{ warn: effective?.mark === 'not-sent' }">{{ mark }}</span>
      <UiButton v-if="effective?.mark === 'not-sent' && canSend" type="button" size="xs" variant="outline" :disabled="busy" @click="act('resend')">Send again</UiButton>
      <template v-if="says">
        <span class="says">Contacts says: {{ says }}</span>
        <UiButton type="button" size="xs" variant="outline" :disabled="busy" @click="act('use-contacts')">Use this</UiButton>
      </template>
    </div>
  </div>
</template>

<style scoped>
.fe { display: grid; grid-template-columns: 120px minmax(0, 1fr); gap: 4px 14px; padding: 10px 0; border-top: 1px solid var(--line); }
.fe:first-child { border-top: 0; padding-top: 0; }
.fe-label { color: var(--text-muted); font-size: 13px; padding-top: 2px; }
.fe.editing .fe-label { padding-top: 8px; }
.fe-val { display: flex; flex-direction: column; gap: 2px; min-width: 0; overflow-wrap: anywhere; }
.fe-val .notes { white-space: pre-wrap; }
.muted { color: var(--text-muted); }
.fe-form { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.fe-row { display: flex; gap: 6px; align-items: center; }
.fe-row :deep(input) { flex: 1; min-width: 0; }
.fe-type { color: var(--text-muted); font-size: 12px; flex: none; }
.fe-add { align-self: flex-start; }
.fe-bday { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.fe-bday .d { width: 76px; }
.fe-bday .y { width: 150px; }
.fe-age { width: 100px; }
.fe-hint { margin: 0; font-size: 12px; color: var(--text-muted); }
.fe-err { margin: 0; font-size: 13px; color: var(--bad); }
.fe-save { display: flex; gap: 8px 16px; align-items: center; flex-wrap: wrap; }
.fe-check { display: inline-flex; gap: 8px; align-items: center; font-size: 13px; min-height: 32px; cursor: pointer; }
.fe-marks { grid-column: 2; display: flex; gap: 6px 10px; align-items: center; flex-wrap: wrap; font-size: 12.5px; }
.tag.warn { color: var(--bad); border-color: color-mix(in oklab, var(--bad) 45%, transparent); }
.says { color: var(--soft); overflow-wrap: anywhere; }
/* stacked in a narrow column (the profile's side column) as on a phone */
@container (max-width: 420px) {
  .fe { grid-template-columns: minmax(0, 1fr); }
  .fe.editing .fe-label { padding-top: 0; }
  .fe-marks { grid-column: 1; }
}
@media (max-width: 859.98px) {
  .fe { grid-template-columns: minmax(0, 1fr); }
  .fe.editing .fe-label { padding-top: 0; }
  .fe-marks { grid-column: 1; }
  .fe-check { min-height: 44px; }
}
</style>
