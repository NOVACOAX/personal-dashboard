<script setup lang="ts">
import { ChevronLeft } from 'lucide-vue-next'
import type { ContactFieldKey, Profile } from '~/utils/people'

// A profile (spec §10.2): the header, the contact fields with their marks (editable with Edit), relations, Together,
// Seen and the links to Google and Immich.
const route = useRoute()
const id = computed(() => Number(route.params.id))
const opts = { server: false, lazy: true } as const
const { data: profile, error, refresh } = useFetch<Profile>(() => `/api/persons/${id.value}`, opts)
const { data: settings } = useFetch<{ sendDefaults: Record<string, boolean> }>('/api/settings/people', opts)
useHead({ title: () => profile.value?.name ?? 'Person' })

const editing = ref(false)
const picking = ref(false)
const faceVersion = ref(0)
watch(id, () => { editing.value = false })
const notFound = computed(() => (error.value as { statusCode?: number } | null)?.statusCode === 404)

const FIELDS: { key: ContactFieldKey; label: string }[] = [
  { key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email' }, { key: 'address', label: 'Address' },
  { key: 'birthday', label: 'Birthday' }, { key: 'notes', label: 'Notes' },
]
const shownFields = computed(() => FIELDS.filter((f) => {
  if (editing.value || !profile.value) return true
  const e = profile.value.fields[f.key]
  const v = e.value
  return (Array.isArray(v) ? v.length : v) || e.mark || e.contactSays != null
}))
const canSend = computed(() => profile.value?.links.contact === 'linked')
const sendDefault = (k: string) => settings.value?.sendDefaults[k] ?? false
const ageHint = computed(() => {
  const t = profile.value?.ageTyped
  return t ? `Set on ${dateLabel(t.at)}; goes up by one each year from then.` : 'It goes up by one each year from the day you set it.'
})
const showAge = computed(() => !profile.value?.birthday?.year)
const changed = () => refresh()
const photoChanged = async () => { faceVersion.value++; await refresh() }
</script>

<template>
  <div class="wrap">
    <NuxtLink to="/people" class="back"><ChevronLeft :size="16" aria-hidden="true" />People</NuxtLink>
    <EmptyState v-if="notFound" title="No one here" text="This profile was removed from People, or never existed." />
    <LoadState v-else :ready="!!profile" :failed="!!error" what="this profile">
      <PeopleProfileHeader :profile="profile!" :editing="editing" :face-version="faceVersion" @edit="editing = !editing" @photo="picking = true" @changed="changed" />
      <div class="grid">
        <div class="s7 col">
          <Card title="Details" :sub="profile!.links.contact === 'deleted' ? 'Contact deleted in Google' : !profile!.links.contact ? 'Not linked to a contact: edits stay on the dashboard.' : undefined">
            <div class="fields">
              <template v-if="editing">
                <PeopleFieldEditor
                  :person-id="profile!.id" field="name" label="Name" :value="profile!.name" editing
                  :effective="{ value: profile!.name, mark: profile!.unsent.name ? 'not-sent' : null, contactSays: null }"
                  :can-send="canSend" :etag="profile!.etag" :send-default="sendDefault('name')" :immich="!!profile!.immichId" @changed="changed"
                />
                <PeopleFieldEditor :person-id="profile!.id" field="relationToMe" label="To you" :value="profile!.relationToMe" editing @changed="changed" />
              </template>
              <PeopleFieldEditor
                v-for="f in shownFields" :key="f.key" :person-id="profile!.id" :field="f.key" :label="f.label"
                :value="profile!.fields[f.key].value" :effective="profile!.fields[f.key]" :editing="editing"
                :can-send="canSend" :etag="profile!.etag" :send-default="sendDefault(f.key)" @changed="changed"
              />
              <PeopleFieldEditor
                v-if="editing && showAge" :person-id="profile!.id" field="age" label="Age, if you don't know the date"
                :value="profile!.ageTyped?.age ?? null" editing :hint="ageHint" @changed="changed"
              />
              <p v-if="!editing && !shownFields.length" class="m-0 text-[13px] text-muted-foreground">Nothing yet. Edit to add a phone, email or birthday.</p>
            </div>
          </Card>
          <PeopleRelationsCard :profile="profile!" :editing="editing" @changed="changed" />
        </div>
        <div class="s5 col">
          <PeopleTogetherCard v-if="profile!.together" :together="profile!.together" />
          <PeopleSeenCard :seen="profile!.seen" />
          <Card title="Links">
            <ul class="links">
              <li>
                <template v-if="profile!.links.contact === 'linked'">Google contact <span class="ok" aria-label="linked">✓</span></template>
                <span v-else-if="profile!.links.contact === 'deleted'" class="bad">Contact deleted in Google</span>
                <span v-else class="muted">No Google contact</span>
              </li>
              <li>
                <template v-if="profile!.links.immich">Immich <span class="ok" aria-label="linked">✓</span></template>
                <span v-else class="muted">No face in Immich</span>
              </li>
            </ul>
          </Card>
        </div>
      </div>
      <PeoplePhotoPicker v-model:open="picking" :profile="profile!" :send-default="sendDefault('photo')" @changed="photoChanged" />
    </LoadState>
  </div>
</template>

<style scoped>
.back { display: inline-flex; align-items: center; gap: 2px; color: var(--text-muted); font-size: 13px; text-decoration: none; width: fit-content; min-height: 32px; }
.back:hover { color: var(--text); }
.col { display: flex; flex-direction: column; gap: var(--gap); min-width: 0; }
.fields { display: flex; flex-direction: column; }
.links { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px 20px; }
.ok { color: var(--good); }
.bad { color: var(--bad); }
.muted { color: var(--text-muted); }
@media (max-width: 859.98px) {
  .back { min-height: 44px; }
}
</style>
