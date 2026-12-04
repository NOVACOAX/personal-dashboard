<script setup lang="ts">
import type { PersonRow } from '~/utils/people'

// One person on the People page: face, name, relation to the owner and when they were last seen. Opens the profile.
const props = defineProps<{ person: PersonRow; now: Date }>()
const seen = computed(() => lastSeenLabel(props.person.lastSeenAt, props.now))
</script>

<template>
  <NuxtLink :to="`/people/${person.id}`" class="row">
    <PeopleAvatar :src="person.hasFace ? `/api/persons/${person.id}/face` : null" :name="person.name" />
    <span class="who">
      <strong>{{ person.name }}</strong>
      <span v-if="person.relation" class="rel">{{ person.relation }}</span>
    </span>
    <span v-if="seen" class="seen">{{ seen }}</span>
  </NuxtLink>
</template>

<style scoped>
.row { display: flex; align-items: center; gap: 12px; padding: 10px 12px; border-radius: 8px; color: inherit; text-decoration: none; min-height: 56px; }
.row:hover { background: var(--panel2); }
.who { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.who strong { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rel { color: var(--text-muted); font-size: 13px; text-transform: capitalize; }
.seen { color: var(--text-muted); font-size: 13px; white-space: nowrap; flex: none; }
@media (max-width: 859.98px) {
  .row { padding: 8px 6px; }
  .seen { font-size: 12px; }
}
</style>
