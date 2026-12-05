<script setup lang="ts">
import type { Crop, EditAnswer, Profile } from '~/utils/people'

// Change photo (people redesign §5): any photo together, their Immich face or the contact's own photo, cropped to a
// square. Nothing is uploaded: the pick and its crop become their face across the dashboard, and go to Google only
// with "Also use it as the Google contact's photo" ticked.
type Kind = 'immich-person' | 'immich-asset' | 'google-contact'
type Pick = { kind: Kind; id: string; crop?: Crop }
type Chip = { key: string; label: string; filter?: { month?: string; year?: number }; only?: Kind }
const props = defineProps<{ profile: Profile; sendDefault: boolean }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ changed: [] }>()
const PAGE = 60

const chips = computed<Chip[]>(() => {
  const t = props.profile.together
  const bars = togetherBars(t?.perMonth ?? []).filter(b => b.photos)
  const years = new Set(bars.map(b => b.key.slice(0, 4))).size > 1
  return [
    ...(t?.photos ? [{ key: 'all', label: `All ${t.photos.toLocaleString('en-GB')}`, filter: {} }] : []),
    ...(props.profile.immichId ? [{ key: 'face', label: 'Immich face', only: 'immich-person' as const }] : []),
    ...(props.profile.contactPhoto ? [{ key: 'contact', label: 'Contact photo', only: 'google-contact' as const }] : []),
    ...bars.map(b => ({ key: b.key, label: b.filter.month && years ? `${b.label} ${b.key.slice(2, 4)}` : b.label, filter: b.filter })).reverse(),
  ]
})
const chip = ref<Chip | null>(null)
const ids = ref<string[]>([])
const total = ref(0)
const loading = ref(false)
const failed = ref(false)
const chosen = ref<Pick | null>(null)
const send = ref(false)
const busy = ref(false)
const canSend = computed(() => props.profile.links.contact === 'linked')
let asked = 0

const srcOf = (p: Pick, large = false) => p.kind === 'immich-asset'
  ? `/api/photos/${encodeURIComponent(p.id)}/thumbnail${large ? '?size=preview' : ''}`
  : p.kind === 'immich-person' ? `/api/images/immich-person/${p.id}` : `/api/images/google-contact/${p.id}`
const tiles = computed<Pick[]>(() => {
  if (chip.value?.only === 'immich-person') return [{ kind: 'immich-person', id: props.profile.immichId! }]
  if (chip.value?.only === 'google-contact') return [{ kind: 'google-contact', id: props.profile.contactPhoto! }]
  return ids.value.map(id => ({ kind: 'immich-asset', id }))
})
const same = (a: Pick | null, b: Pick | null) => a?.kind === b?.kind && a?.id === b?.id

async function load(reset: boolean) {
  const f = chip.value?.filter
  if (!f) { ids.value = []; total.value = 0; return }
  const ask = ++asked
  loading.value = true
  failed.value = false
  try {
    const r = await $fetch<{ ids: string[]; total: number }>(`/api/persons/${props.profile.id}/photos`, { query: { ...f, offset: reset ? 0 : ids.value.length, limit: PAGE } })
    if (ask !== asked) return
    ids.value = reset ? r.ids : [...ids.value, ...r.ids]
    total.value = r.total
  } catch { if (ask === asked) failed.value = true } finally { if (ask === asked) loading.value = false }
}
watch(chip, () => load(true))
watch(open, (o) => {
  if (!o) return
  const p = props.profile.photo
  chosen.value = p ? { ...p } : null
  send.value = props.sendDefault
  chip.value = (p?.kind === 'immich-person' && chips.value.find(c => c.key === 'face')) || (p?.kind === 'google-contact' && chips.value.find(c => c.key === 'contact')) || chips.value[0] || null
}, { immediate: true })

// infinite scroll: the sentinel under the grid loads the next page when it comes into view
const sentinel = ref<HTMLElement | null>(null)
let io: IntersectionObserver | undefined
watch(sentinel, (el) => {
  io?.disconnect()
  if (!el) return
  io = new IntersectionObserver((es) => { if (es[0]?.isIntersecting && !loading.value && ids.value.length < total.value) load(false) }, { root: el.parentElement, rootMargin: '200px' })
  io.observe(el)
})
onBeforeUnmount(() => io?.disconnect())

function choose(p: Pick) { chosen.value = same(chosen.value, p) ? chosen.value : { ...p } }
const crop = computed({
  get: () => chosen.value?.crop,
  set: (c) => { if (chosen.value && c) chosen.value = { ...chosen.value, crop: c } },
})
// A photo from the library is only ever used cropped: until the cropper has framed it (its image loaded), it can't be saved.
const ready = computed(() => !!chosen.value && (chosen.value.kind !== 'immich-asset' || !!chosen.value.crop))
const unchanged = computed(() => {
  const a = chosen.value, b = props.profile.photo
  const r = (c?: Crop) => (c ? [c.x, c.y, c.w].map(v => v.toFixed(4)).join() : '')
  return same(a, b) && r(a?.crop) === r(b?.crop)
})

async function save(value: Pick | null) {
  busy.value = true
  try {
    const a = await $fetch<EditAnswer>(`/api/persons/${props.profile.id}/fields`, {
      method: 'PATCH', body: { field: 'photo', value, ...(canSend.value ? { sendToContacts: send.value && value?.kind !== 'google-contact' } : {}) },
    })
    notify(a.contacts === 'failed' ? 'error' : 'ok', a.contacts === 'failed' ? "Saved here. Couldn't update the Google contact, so it's marked Not sent to Contacts." : a.contacts === 'sent' ? 'Photo changed, and updated in the Google contact' : 'Photo changed')
    open.value = false
    emit('changed')
  } catch (e) { notify('error', errorText(e)) } finally { busy.value = false }
}
</script>

<template>
  <UiDialog v-model:open="open">
    <UiDialogContent class="pp max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[920px]">
      <UiDialogHeader>
        <UiDialogTitle>Change photo</UiDialogTitle>
        <UiDialogDescription>Pick any photo with {{ profile.name }}, then move and zoom to frame their face.</UiDialogDescription>
      </UiDialogHeader>
      <p v-if="!chips.length" class="m-0 text-[13px] text-muted-foreground">
        No faces or photos of them yet. Name their face in Immich to have photos to pick from.
      </p>
      <div v-else class="body">
        <div class="left">
          <div class="chips" role="group" aria-label="Show">
            <button v-for="c in chips" :key="c.key" type="button" class="chip" :aria-pressed="chip?.key === c.key" @click="chip = c">{{ c.label }}</button>
          </div>
          <div class="pscroll">
            <p v-if="failed" class="m-0 text-[13px] text-destructive" role="alert">Couldn't load the photos. <button type="button" class="retry" @click="load(!ids.length)">Try again</button></p>
            <div class="pgrid" role="radiogroup" aria-label="Photo">
              <button
                v-for="(t, i) in tiles" :key="`${t.kind}:${t.id}`" type="button" role="radio" class="tile"
                :aria-checked="same(chosen, t)" :aria-label="t.kind === 'immich-asset' ? `Photo ${i + 1}` : t.kind === 'immich-person' ? 'Their face in Immich' : 'The contact\'s photo'"
                @click="choose(t)"
              >
                <ImgTile :src="srcOf(t)" />
              </button>
            </div>
            <div v-if="tiles.length && chip?.filter" ref="sentinel" class="sentinel" />
            <p v-if="loading" class="m-0 text-[13px] text-muted-foreground">Loading…</p>
          </div>
        </div>
        <div class="right">
          <PeopleCropper v-if="chosen" :key="`${chosen.kind}:${chosen.id}`" v-model="crop" :src="srcOf(chosen, true)" />
          <p v-else class="none">Pick a photo to frame their face.</p>
          <label v-if="canSend && chosen?.kind !== 'google-contact'" class="check"><UiCheckbox v-model="send" aria-label="Also use it as the Google contact's photo" /> Also use it as the Google contact's photo</label>
        </div>
      </div>
      <UiDialogFooter class="foot">
        <UiButton v-if="profile.photo" type="button" variant="ghost" class="sm:mr-auto" :disabled="busy" @click="save(null)">Use the usual face</UiButton>
        <UiButton type="button" variant="ghost" @click="open = false">Cancel</UiButton>
        <UiButton type="button" :disabled="busy || !ready || unchanged" @click="save(chosen)">Use this photo</UiButton>
      </UiDialogFooter>
    </UiDialogContent>
  </UiDialog>
</template>

<style scoped>
.body { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 18px; min-height: 0; }
.left { display: flex; flex-direction: column; gap: 10px; min-width: 0; min-height: 0; }
.chips { display: flex; gap: 6px; flex-wrap: wrap; }
.chip { border: 1px solid var(--line); background: var(--panel); color: var(--text); border-radius: 999px; padding: 4px 11px; font: inherit; font-size: 13px; cursor: pointer; min-height: 30px; }
.chip[aria-pressed='true'] { background: var(--text); color: var(--panel); border-color: var(--text); }
.chip:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
.pscroll { max-height: 420px; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; padding: 2px; }
.pgrid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); grid-auto-rows: max-content; gap: 4px; }
.tile { aspect-ratio: 1; padding: 0; border: 0; border-radius: 6px; overflow: hidden; background: var(--panel2); cursor: pointer; outline-offset: -3px; }
.tile :deep(.imgtile) { border: 0; border-radius: 0; }
.tile[aria-checked='true'] { outline: 3px solid var(--brand); }
.tile:focus-visible { outline: 3px solid var(--brand); }
.sentinel { height: 1px; }
.right { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.none { margin: 0; display: grid; place-items: center; aspect-ratio: 1; border: 1px dashed var(--line); border-radius: 12px; color: var(--text-muted); font-size: 13px; text-align: center; padding: 16px; }
.check { display: inline-flex; gap: 8px; align-items: center; font-size: 13px; min-height: 36px; cursor: pointer; }
.retry { background: none; border: 0; padding: 0; color: inherit; font: inherit; text-decoration: underline; cursor: pointer; }
.foot { gap: 8px; position: sticky; bottom: -1.5rem; margin: 0 -1.5rem -1.5rem; padding: 12px 1.5rem 1.5rem; background: var(--background); border-top: 1px solid var(--line); z-index: 1; }
@media (max-width: 859.98px) {
  .body { grid-template-columns: minmax(0, 1fr); }
  .right :deep(.frame) { max-width: 280px; width: 100%; align-self: center; }
  .pgrid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .pscroll { max-height: 240px; }
  .chip { min-height: 36px; }
  .check { min-height: 44px; }
}
</style>
