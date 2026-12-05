<script setup lang="ts">
import { X } from 'lucide-vue-next'
import { RELATION_WORDS } from '~~/shared/relations'
import type { PersonRow, Profile, RelationKind } from '~/utils/people'

// Their people (spec §9, people redesign §2): each line is the other person's face and what they are to this one,
// linking to their profile. + Add picks a person and the word for each side, prefilled from each one's Google gender.
const props = defineProps<{ profile: Profile; editing: boolean }>()
const emit = defineEmits<{ changed: [] }>()

const adding = ref(false)
const q = ref('')
const hits = ref<PersonRow[]>([])
const other = ref<{ id: number; name: string; gender: string | null } | null>(null)
const kind = ref<RelationKind>('friend')
const theirWord = ref('')
const myWord = ref('')
const busy = ref(false)
const WORDS = [...new Set(RELATION_WORDS.flatMap(r => [...r.a, ...r.b]))]

let timer: ReturnType<typeof setTimeout> | undefined
let run = 0
async function search() {
  const mine = ++run
  try {
    const r = await $fetch<{ people: PersonRow[] }>('/api/persons', { query: { q: q.value, sort: 'az' } })
    const taken = new Set([props.profile.id, ...props.profile.relations.map(x => x.otherId)])
    if (mine === run) hits.value = r.people.filter(p => !taken.has(p.id)).slice(0, 8)
  } catch { if (mine === run) hits.value = [] }
}
watch(q, () => { clearTimeout(timer); timer = setTimeout(search, 200) })
function open() { adding.value = true; other.value = null; kind.value = 'friend'; q.value = ''; search() }

async function pick(p: PersonRow) {
  other.value = { id: p.id, name: p.name, gender: null }
  prefill()
  try {
    const full = await $fetch<Profile>(`/api/persons/${p.id}`)
    if (other.value?.id === p.id) { other.value.gender = full.gender; prefill() }
  } catch { /* words stay neutral */ }
}
function prefill() {
  const w = relationWords(kind.value, props.profile.gender, other.value?.gender)
  theirWord.value = w.theirWord
  myWord.value = w.myWord
}
watch(kind, prefill)

async function add() {
  if (!other.value || !theirWord.value.trim() || !myWord.value.trim()) return
  busy.value = true
  try {
    await $fetch(`/api/persons/${props.profile.id}/relations`, { method: 'POST', body: { otherId: other.value.id, myWord: myWord.value.trim(), theirWord: theirWord.value.trim() } })
    notify('ok', `Added ${other.value.name}`)
    adding.value = false
    emit('changed')
  } catch (e) { notify('error', errorText(e)) } finally { busy.value = false }
}
async function remove(rid: number, name: string) {
  busy.value = true
  try {
    await $fetch(`/api/persons/${props.profile.id}/relations/${rid}`, { method: 'DELETE' })
    notify('ok', `Removed ${name} from their people`)
    emit('changed')
  } catch (e) { notify('error', errorText(e)) } finally { busy.value = false }
}
const id = useId()
</script>

<template>
  <Card title="Their people">
    <template #more>
      <UiButton v-if="!adding" type="button" size="sm" variant="ghost" @click="open">+ Add</UiButton>
    </template>
    <ul v-if="profile.relations.length" class="rels">
      <li v-for="r in profile.relations" :key="r.id">
        <NuxtLink :to="`/people/${r.otherId}`" class="rel">
          <span class="rf"><ImgTile :src="`/api/persons/${r.otherId}/face`" :letter="initialsOf(r.otherName)" /></span>
          <span class="rt"><b>{{ r.otherName }}</b><small>{{ r.word }}</small></span>
        </NuxtLink>
        <UiButton v-if="editing" type="button" variant="ghost" size="icon-sm" :aria-label="`Remove ${r.otherName} from their people`" :disabled="busy" @click="remove(r.id, r.otherName)"><X /></UiButton>
      </li>
    </ul>
    <p v-else-if="!adding" class="m-0 text-[13px] text-muted-foreground">No one yet.</p>

    <div v-if="adding" class="add">
      <template v-if="!other">
        <UiLabel :for="`${id}-q`" class="sr-only">Find a person</UiLabel>
        <UiInput :id="`${id}-q`" v-model="q" type="search" placeholder="Find a person" autocomplete="off" />
        <ul v-if="hits.length" class="hits">
          <li v-for="h in hits" :key="h.id">
            <button type="button" @click="pick(h)"><PeopleAvatar :src="h.hasFace ? `/api/persons/${h.id}/face` : null" :name="h.name" :size="28" />{{ h.name }}</button>
          </li>
        </ul>
        <p v-else class="m-0 text-[13px] text-muted-foreground">No one else called that.</p>
        <UiButton type="button" size="sm" variant="ghost" class="self-start" @click="adding = false">Cancel</UiButton>
      </template>
      <form v-else class="words" @submit.prevent="add">
        <label class="row">
          <span>{{ other.name }} is {{ profile.name }}'s</span>
          <UiNativeSelect v-model="kind">
            <UiNativeSelectOption v-for="k in RELATION_KINDS" :key="k.id" :value="k.id">{{ k.label }}</UiNativeSelectOption>
          </UiNativeSelect>
        </label>
        <label class="row">
          <span>Shown on {{ profile.name }}'s profile</span>
          <UiInput v-model="theirWord" :list="`${id}-w`" maxlength="40" required />
        </label>
        <label class="row">
          <span>Shown on {{ other.name }}'s profile</span>
          <UiInput v-model="myWord" :list="`${id}-w`" maxlength="40" required />
        </label>
        <datalist :id="`${id}-w`"><option v-for="w in WORDS" :key="w" :value="w" /></datalist>
        <span class="btns">
          <UiButton type="submit" size="sm" :disabled="busy || !theirWord.trim() || !myWord.trim()">Add</UiButton>
          <UiButton type="button" size="sm" variant="ghost" @click="other = null">Back</UiButton>
          <UiButton type="button" size="sm" variant="ghost" @click="adding = false">Cancel</UiButton>
        </span>
      </form>
    </div>
  </Card>
</template>

<style scoped>
.rels { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
.rels li { display: flex; align-items: center; gap: 4px; }
.rel { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; padding: 4px; margin: 0 -4px; border-radius: 8px; color: inherit; text-decoration: none; min-height: 44px; }
.rel:hover { background: var(--panel2); }
.rel:focus-visible { outline: 2px solid var(--c-photo); outline-offset: 0; }
.rf { flex: none; width: 36px; height: 36px; border-radius: 30%; overflow: hidden; }
.rf :deep(.imgtile) { border: 0; border-radius: 0; font-size: 13px; background: color-mix(in oklab, var(--c-photo) 14%, var(--panel2)); }
.rt { min-width: 0; display: flex; flex-direction: column; line-height: 1.25; }
.rt b { font-weight: 500; font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rt small { color: var(--text-muted); font-size: 12px; }
.add { display: flex; flex-direction: column; gap: 8px; }
.hits { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.hits button { display: flex; gap: 10px; align-items: center; width: 100%; text-align: left; padding: 6px 8px; min-height: 44px; border: 0; border-radius: 6px; background: none; font: inherit; color: inherit; cursor: pointer; }
.hits button:hover { background: var(--panel2); }
.words { display: flex; flex-direction: column; gap: 10px; }
.row { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; font-size: 13.5px; }
.row span { color: var(--soft); overflow-wrap: anywhere; }
.btns { display: flex; gap: 6px; flex-wrap: wrap; }
</style>
