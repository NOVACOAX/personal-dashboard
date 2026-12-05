<script setup lang="ts">
import { ChevronLeft } from 'lucide-vue-next'
import type { Inbox } from '~/utils/people'

// Review (people redesign §1): the People page's to-dos on their own page — Add from contacts, Faces to name and
// Suggestions, as they worked before.
useHead({ title: 'Review people' })
const opts = { server: false, lazy: true } as const
const { data: inbox, error, refresh: refreshInbox } = useFetch<Inbox>('/api/persons/inbox', opts)
const { data: addable, refresh: refreshAddable } = useFetch<{ total: number }>('/api/persons/contacts', { ...opts, query: { q: '' } })
const changed = () => Promise.all([refreshInbox(), refreshAddable()])
const empty = computed(() => inbox.value && !inbox.value.faces.length && !inbox.value.suggestions.length && !addable.value?.total)
</script>

<template>
  <div class="wrap">
    <NuxtLink to="/people" class="back"><ChevronLeft :size="16" aria-hidden="true" />People</NuxtLink>
    <h1 class="m-0">Review</h1>
    <LoadState :ready="!!inbox" :failed="!!error" what="the to-dos">
      <EmptyState v-if="empty" title="Nothing to review" text="New faces and contacts show up here after the next sync." />
      <PeopleInbox v-else :inbox="inbox ?? null" :contacts-to-add="addable?.total ?? 0" open @changed="changed" />
    </LoadState>
  </div>
</template>

<style scoped>
.back { display: inline-flex; align-items: center; gap: 2px; color: var(--text-muted); font-size: 13px; text-decoration: none; width: fit-content; min-height: 32px; }
.back:hover { color: var(--text); }
@media (max-width: 859.98px) { .back { min-height: 44px; } }
</style>
