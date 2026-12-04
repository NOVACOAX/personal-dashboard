<script setup lang="ts">
import { MoreHorizontal } from 'lucide-vue-next'
import type { EditAnswer, Profile } from '~/utils/people'

// The top of a profile (spec §10.2): face, name, relation to the owner, age, birthday, the first phone, email and
// address; Edit, and a ⋯ menu with Change photo and Remove from People (asked once, in the page).
const props = defineProps<{ profile: Profile; editing: boolean; faceVersion: number }>()
const emit = defineEmits<{ edit: []; photo: []; changed: [] }>()
const now = new Date()

const facts = computed(() => [props.profile.relationToMe, ageLabel(props.profile.age), props.profile.birthday ? `birthday ${birthdayLine(props.profile.birthday, now)}` : '']
  .filter(Boolean).map(s => s!.charAt(0).toUpperCase() + s!.slice(1)))
const reach = computed(() => {
  const f = props.profile.fields
  return [f.phone.value[0]?.value, f.email.value[0]?.value, f.address.value[0]?.formatted].filter((s): s is string => Boolean(s))
})
const face = computed(() => (props.profile.hasFace ? `/api/persons/${props.profile.id}/face?v=${props.faceVersion}` : null))

const asking = ref(false)
const busy = ref(false)
async function remove() {
  busy.value = true
  try {
    await $fetch(`/api/persons/${props.profile.id}/hide`, { method: 'POST' })
    notify('ok', `Removed ${props.profile.name} from People`)
    await navigateTo('/people')
  } catch (e) { notify('error', errorText(e)) } finally { busy.value = false }
}
async function resend(field: 'name' | 'photo') {
  busy.value = true
  try {
    const a = await $fetch<EditAnswer>(`/api/persons/${props.profile.id}/fields/${field}/resend`, { method: 'POST' })
    notify(a.contacts === 'sent' ? 'ok' : 'error', a.contacts === 'sent' ? 'Updated in Contacts' : a.contacts === 'conflict' ? 'Changed in Contacts meanwhile. Edit and save again.' : "Couldn't update Contacts")
    emit('changed')
  } catch (e) { notify('error', errorText(e)) } finally { busy.value = false }
}
</script>

<template>
  <header class="ph">
    <PeopleAvatar :src="face" :name="profile.name" :size="72" />
    <div class="ph-main">
      <h1>{{ profile.name }}</h1>
      <p v-if="facts.length" class="ph-facts">{{ facts.join(' · ') }}</p>
      <p v-if="reach.length" class="ph-reach">
        <span v-for="r in reach" :key="r">{{ r }}</span>
      </p>
      <p v-for="f in (['name', 'photo'] as const).filter(k => profile.unsent[k])" :key="f" class="ph-unsent">
        <span class="tag warn">{{ f === 'name' ? 'Name' : 'Photo' }} not sent to Contacts</span>
        <UiButton v-if="profile.links.contact === 'linked'" type="button" size="xs" variant="outline" :disabled="busy" @click="resend(f)">Send again</UiButton>
      </p>
    </div>
    <div class="ph-acts">
      <UiButton type="button" :variant="editing ? 'default' : 'outline'" size="sm" @click="emit('edit')">{{ editing ? 'Done' : 'Edit' }}</UiButton>
      <UiDropdownMenu>
        <UiDropdownMenuTrigger as-child>
          <UiButton type="button" variant="ghost" size="icon-sm" aria-label="More"><MoreHorizontal /></UiButton>
        </UiDropdownMenuTrigger>
        <UiDropdownMenuContent align="end">
          <UiDropdownMenuItem @select="emit('photo')">Change photo</UiDropdownMenuItem>
          <UiDropdownMenuItem @select="asking = true">Remove from People</UiDropdownMenuItem>
        </UiDropdownMenuContent>
      </UiDropdownMenu>
    </div>
  </header>
  <div v-if="asking" class="ph-ask" role="alertdialog" aria-labelledby="ph-ask-t">
    <p id="ph-ask-t">Remove {{ profile.name }} from People? Their contact and their face in Immich stay as they are.</p>
    <span class="ph-ask-btns">
      <UiButton type="button" size="sm" variant="destructive" :disabled="busy" @click="remove">Remove</UiButton>
      <UiButton type="button" size="sm" variant="ghost" @click="asking = false">Cancel</UiButton>
    </span>
  </div>
</template>

<style scoped>
.ph { display: flex; gap: 16px; align-items: flex-start; }
.ph-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.ph-main h1 { margin: 0; font-size: 26px; font-weight: 600; letter-spacing: -0.01em; overflow-wrap: anywhere; }
.ph-facts { margin: 0; color: var(--soft); }
.ph-reach { margin: 0; display: flex; flex-wrap: wrap; gap: 2px 14px; color: var(--text-muted); font-size: 13.5px; min-width: 0; }
.ph-reach span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.ph-unsent { margin: 2px 0 0; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.tag.warn { color: var(--bad); border-color: color-mix(in oklab, var(--bad) 45%, transparent); }
.ph-acts { display: flex; gap: 4px; align-items: center; flex: none; }
.ph-ask { display: flex; gap: 10px 16px; align-items: center; justify-content: space-between; flex-wrap: wrap; padding: 12px 14px; border: 1px solid color-mix(in oklab, var(--bad) 45%, var(--line)); border-radius: 10px; background: var(--panel); }
.ph-ask p { margin: 0; }
.ph-ask-btns { display: flex; gap: 6px; }
@media (max-width: 859.98px) {
  .ph { flex-wrap: wrap; gap: 12px; }
  .ph :deep(.av) { width: 56px !important; height: 56px !important; }
  .ph-main { flex-basis: calc(100% - 68px); }
  .ph-main h1 { font-size: 22px; }
  .ph-acts { width: 100%; }
  .ph-acts > :first-child { flex: 1; min-height: 44px; }
}
</style>
