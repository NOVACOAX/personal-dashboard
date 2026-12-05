<script setup lang="ts">
import { Mail, MessageCircle, MoreHorizontal, Phone } from 'lucide-vue-next'
import type { EditAnswer, Profile } from '~/utils/people'

// The hero of a profile (people redesign §2): a big face, the name, one line of facts, then Call / WhatsApp / Email
// when there's a number or address, Edit, and ⋯ with Change photo, Link / Unlink, This is me, Remove from People.
// Unlink and Remove ask once, in the page.
const props = defineProps<{ profile: Profile; editing: boolean; faceVersion: number }>()
const emit = defineEmits<{ edit: []; photo: []; link: []; changed: [] }>()
const now = new Date()

const facts = computed(() => {
  const p = props.profile
  const known = [p.isMe ? 'you' : p.relationToMe, ageLabel(p.age), p.birthday ? `birthday ${birthdayLine(p.birthday, now)}` : ''].filter(Boolean) as string[]
  if (!known.length && p.together?.photos) known.push(lastSeenLabel(p.together.last, now), `since ${spanLabel(p.together.first, p.together.first)}`)
  return known.map((s, i) => (i ? s : s.charAt(0).toUpperCase() + s.slice(1))).join(' · ')
})
const phone = computed(() => props.profile.fields.phone.value[0]?.value ?? null)
const email = computed(() => props.profile.fields.email.value[0]?.value ?? null)
const wa = computed(() => (phone.value ? waLink(phone.value) : null))
const face = computed(() => (props.profile.hasFace ? `/api/persons/${props.profile.id}/face?v=${props.faceVersion}` : null))
const linked = computed(() => props.profile.links.contact === 'linked')
const canUnlink = computed(() => linked.value && !!props.profile.immichId)

const asking = ref<null | 'remove' | 'unlink'>(null)
const busy = ref(false)
async function run(fn: () => Promise<void>) {
  busy.value = true
  try { await fn() } catch (e) { notify('error', errorText(e)) } finally { busy.value = false }
}
const remove = () => run(async () => {
  await $fetch(`/api/persons/${props.profile.id}/hide`, { method: 'POST' })
  notify('ok', `Removed ${props.profile.name} from People`)
  await navigateTo('/people')
})
const unlink = () => run(async () => {
  await $fetch(`/api/persons/${props.profile.id}/unlink`, { method: 'POST' })
  notify('ok', `Unlinked ${props.profile.name} from the Google contact`)
  asking.value = null
  emit('changed')
})
const setMe = (me: boolean) => run(async () => {
  await $fetch('/api/settings/people', { method: 'PUT', body: { me: me ? props.profile.id : null } })
  notify('ok', me ? `${props.profile.name} is you now` : `${props.profile.name} isn't you any more`)
  emit('changed')
})
const resend = (field: 'name' | 'photo') => run(async () => {
  const a = await $fetch<EditAnswer>(`/api/persons/${props.profile.id}/fields/${field}/resend`, { method: 'POST' })
  notify(a.contacts === 'sent' ? 'ok' : 'error', a.contacts === 'sent' ? 'Updated in Contacts' : a.contacts === 'conflict' ? 'Changed in Contacts meanwhile. Edit and save again.' : "Couldn't update Contacts")
  emit('changed')
})
</script>

<template>
  <header class="hero">
    <span class="face"><ImgTile :src="face" :letter="initialsOf(profile.name)" /></span>
    <div class="hero-main">
      <h1>{{ profile.name }}</h1>
      <p v-if="facts" class="facts">{{ facts }}</p>
      <p v-for="f in (['name', 'photo'] as const).filter(k => profile.unsent[k])" :key="f" class="unsent">
        <span class="tag warn">{{ f === 'name' ? 'Name' : 'Photo' }} not sent to Contacts</span>
        <UiButton v-if="linked" type="button" size="xs" variant="outline" :disabled="busy" @click="resend(f)">Send again</UiButton>
      </p>
      <div class="acts">
        <UiButton v-if="phone" as="a" :href="`tel:${phone.replace(/\s+/g, '')}`" variant="outline" size="sm"><Phone aria-hidden="true" />Call</UiButton>
        <UiButton v-if="wa" as="a" :href="wa" target="_blank" rel="noopener" variant="outline" size="sm"><MessageCircle aria-hidden="true" />WhatsApp</UiButton>
        <UiButton v-if="email" as="a" :href="`mailto:${email}`" variant="outline" size="sm"><Mail aria-hidden="true" />Email</UiButton>
        <span class="sp" />
        <UiButton type="button" :variant="editing ? 'default' : 'outline'" size="sm" class="edit" @click="emit('edit')">{{ editing ? 'Done' : 'Edit' }}</UiButton>
        <UiDropdownMenu>
          <UiDropdownMenuTrigger as-child>
            <UiButton type="button" variant="outline" size="icon-sm" aria-label="More"><MoreHorizontal /></UiButton>
          </UiDropdownMenuTrigger>
          <UiDropdownMenuContent align="end">
            <UiDropdownMenuItem @select="emit('photo')">Change photo</UiDropdownMenuItem>
            <UiDropdownMenuItem v-if="!linked && profile.immichId" @select="emit('link')">Link to a contact</UiDropdownMenuItem>
            <UiDropdownMenuItem v-if="canUnlink" @select="asking = 'unlink'">Unlink contact</UiDropdownMenuItem>
            <UiDropdownMenuItem @select="setMe(!profile.isMe)">{{ profile.isMe ? 'Not me' : 'This is me' }}</UiDropdownMenuItem>
            <UiDropdownMenuSeparator />
            <UiDropdownMenuItem @select="asking = 'remove'">Remove from People</UiDropdownMenuItem>
          </UiDropdownMenuContent>
        </UiDropdownMenu>
      </div>
    </div>
  </header>
  <div v-if="asking" class="ask" role="alertdialog" aria-labelledby="hero-ask-t">
    <p v-if="asking === 'remove'" id="hero-ask-t">Remove {{ profile.name }} from People? Their contact and their face in Immich stay as they are.</p>
    <p v-else id="hero-ask-t">Unlink {{ profile.name }} from the Google contact? The profile keeps what it shows now, the contact stays as it is in Google, and they won't be linked again by themselves.</p>
    <span class="ask-btns">
      <UiButton v-if="asking === 'remove'" type="button" size="sm" variant="destructive" :disabled="busy" @click="remove">Remove</UiButton>
      <UiButton v-else type="button" size="sm" variant="destructive" :disabled="busy" @click="unlink">Unlink</UiButton>
      <UiButton type="button" size="sm" variant="ghost" @click="asking = null">Cancel</UiButton>
    </span>
  </div>
</template>

<style scoped>
.hero { display: grid; grid-template-columns: 184px minmax(0, 1fr); gap: 28px; align-items: end; }
.face { display: block; aspect-ratio: 1; border-radius: 22%; overflow: hidden; box-shadow: 0 8px 30px rgb(0 0 0 / 12%); }
.face :deep(.imgtile) { border: 0; border-radius: 0; font-size: 64px; background: color-mix(in oklab, var(--c-photo) 14%, var(--panel2)); }
.hero-main { min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.hero-main h1 { margin: 0; font-size: 40px; font-weight: 600; letter-spacing: -0.03em; line-height: 1.05; overflow-wrap: anywhere; }
.facts { margin: 0 0 8px; color: var(--soft); font-size: 15px; }
.unsent { margin: 0; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.tag.warn { color: var(--bad); border-color: color-mix(in oklab, var(--bad) 45%, transparent); }
.acts { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.sp { flex: 1; }
.ask { display: flex; gap: 10px 16px; align-items: center; justify-content: space-between; flex-wrap: wrap; padding: 12px 14px; border: 1px solid color-mix(in oklab, var(--bad) 45%, var(--line)); border-radius: 10px; background: var(--panel); }
.ask p { margin: 0; max-width: 70ch; }
.ask-btns { display: flex; gap: 6px; }
@media (max-width: 859.98px) {
  .hero { grid-template-columns: 112px minmax(0, 1fr); gap: 12px 16px; align-items: center; }
  .face :deep(.imgtile) { font-size: 40px; }
  .hero-main { display: contents; }
  .hero-main h1 { grid-column: 2; font-size: 26px; align-self: end; }
  .facts { grid-column: 2; margin: 0; font-size: 13px; align-self: start; }
  .face { grid-row: 1 / span 2; }
  .unsent, .acts { grid-column: 1 / -1; }
  .acts > :deep(a) { flex: 1; min-height: 44px; }
  .sp { flex-basis: 100%; height: 0; }
  .sp:first-child { display: none; }
  .edit { flex: 1; min-height: 44px; }
  .acts > :deep(button[aria-label='More']) { width: 44px; height: 44px; }
}
</style>
