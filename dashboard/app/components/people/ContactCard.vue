<script setup lang="ts">
import type { ContactFieldKey, Profile } from '~/utils/people'

// Contact (people redesign §2): the contact fields with their marks, editable in Edit mode (name and To you too), and
// where the link to Google lives: unlinked, it says so and offers "Link to a contact".
const props = defineProps<{ profile: Profile; editing: boolean; sendDefaults: Record<string, boolean> }>()
const emit = defineEmits<{ changed: []; link: [] }>()

const FIELDS: { key: ContactFieldKey; label: string }[] = [
  { key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email' }, { key: 'address', label: 'Address' },
  { key: 'birthday', label: 'Birthday' }, { key: 'notes', label: 'Notes' },
]
const shownFields = computed(() => FIELDS.filter((f) => {
  if (props.editing) return true
  const e = props.profile.fields[f.key]
  const v = e.value
  return (Array.isArray(v) ? v.length : v) || e.mark || e.contactSays != null
}))
const linked = computed(() => props.profile.links.contact === 'linked')
// Any profile without a live contact can link one: a face, or a contact-only profile whose contact was deleted.
const canLink = computed(() => !linked.value)
const first = computed(() => props.profile.name.trim().split(/\s+/)[0] ?? props.profile.name)
const sendDefault = (k: string) => props.sendDefaults[k] ?? false
const ageHint = computed(() => {
  const t = props.profile.ageTyped
  return t ? `Set on ${dateLabel(t.at)}; goes up by one each year from then.` : 'It goes up by one each year from the day you set it.'
})
const showAge = computed(() => !props.profile.birthday?.year)
const changed = () => emit('changed')
</script>

<template>
  <Card title="Contact" :more="linked ? 'Google contact ✓' : undefined">
    <div v-if="!linked" class="unlinked">
      <p v-if="profile.links.contact === 'deleted'">The Google contact was deleted. What's here stays on the dashboard.</p>
      <p v-else-if="!shownFields.length && !editing">{{ first }} isn't linked to a Google contact yet, so there's no phone, email or birthday here.</p>
      <p v-else>Not linked to a Google contact: edits stay on the dashboard.</p>
      <UiButton v-if="canLink" type="button" size="sm" :variant="shownFields.length ? 'outline' : 'default'" class="self-start" @click="emit('link')">Link to a contact</UiButton>
    </div>
    <div v-if="editing || shownFields.length" class="fields">
      <template v-if="editing">
        <PeopleFieldEditor
          :person-id="profile.id" field="name" label="Name" :value="profile.name" editing
          :effective="{ value: profile.name, mark: profile.unsent.name ? 'not-sent' : null, contactSays: null }"
          :can-send="linked" :etag="profile.etag" :send-default="sendDefault('name')" :immich="!!profile.immichId" @changed="changed"
        />
        <PeopleFieldEditor :person-id="profile.id" field="relationToMe" label="To you" :value="profile.relationToMe" editing @changed="changed" />
      </template>
      <PeopleFieldEditor
        v-for="f in shownFields" :key="f.key" :person-id="profile.id" :field="f.key" :label="f.label"
        :value="profile.fields[f.key].value" :effective="profile.fields[f.key]" :editing="editing"
        :can-send="linked" :etag="profile.etag" :send-default="sendDefault(f.key)" @changed="changed"
      />
      <PeopleFieldEditor
        v-if="editing && showAge" :person-id="profile.id" field="age" label="Age, if you don't know the date"
        :value="profile.ageTyped?.age ?? null" editing :hint="ageHint" @changed="changed"
      />
    </div>
    <p v-if="linked && !editing && !shownFields.length" class="m-0 text-[13px] text-muted-foreground">Nothing in the contact yet. Edit to add a phone, email or birthday.</p>
  </Card>
</template>

<style scoped>
.unlinked { display: flex; flex-direction: column; gap: 10px; }
.unlinked p { margin: 0; color: var(--text-muted); font-size: 13.5px; }
.fields { display: flex; flex-direction: column; container-type: inline-size; }
</style>
