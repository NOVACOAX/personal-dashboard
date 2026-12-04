<script setup lang="ts">
import { refDebounced } from '@vueuse/core'
import type { Inbox, PersonRow } from '~/utils/people'

// People (stage 3 people, spec §10.1): everyone with a profile (named faces from Immich and contacts added here),
// by last seen or A–Z, with the to-dos above the list.
useHead({ title: 'People' })
const route = useRoute()
const router = useRouter()
const sort = computed(() => (route.query.sort === 'az' ? 'az' : 'seen'))
const setSort = (v: string) => router.replace({ query: { ...route.query, sort: v === 'az' ? 'az' : undefined } })
const q = ref(typeof route.query.q === 'string' ? route.query.q : '')
const debounced = refDebounced(q, 200)

const opts = { server: false, lazy: true } as const
const { data: list, error: listError, refresh: refreshList } = useFetch<{ people: PersonRow[] }>('/api/persons', { ...opts, query: computed(() => ({ sort: sort.value, q: debounced.value })) })
const { data: inbox, refresh: refreshInbox } = useFetch<Inbox>('/api/persons/inbox', opts)
const { data: addable, refresh: refreshAddable } = useFetch<{ total: number }>('/api/persons/contacts', { ...opts, query: { q: '' } })
const now = new Date()
const changed = () => Promise.all([refreshList(), refreshInbox(), refreshAddable()])
</script>

<template>
  <div class="wrap">
    <div class="head">
      <div>
        <h1>People</h1>
        <p>Named faces from Immich, and the contacts you add</p>
      </div>
    </div>
    <PeopleInbox :inbox="inbox ?? null" :contacts-to-add="addable?.total ?? 0" @changed="changed" />
    <div class="tools-row">
      <UiInput v-model="q" type="search" placeholder="Search people" aria-label="Search people" class="search" />
      <Segmented :model-value="sort" :options="[{ id: 'seen', label: 'Seen' }, { id: 'az', label: 'A–Z' }]" aria-label="Sort" small @update:model-value="setSort" />
    </div>
    <LoadState :ready="!!list" :failed="!!listError" what="people">
      <EmptyState v-if="!list!.people.length && !debounced" title="No people yet" text="Faces you name in Immich appear here by themselves; add others from your contacts above." />
      <p v-else-if="!list!.people.length" class="m-0 text-[13px] text-muted-foreground">No one called that.</p>
      <ul v-else class="people">
        <li v-for="p in list!.people" :key="p.id"><PeoplePersonRow :person="p" :now="now" /></li>
      </ul>
    </LoadState>
  </div>
</template>

<style scoped>
.tools-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.search { flex: 1 1 220px; max-width: 360px; }
.people { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2px 16px; }
@media (max-width: 859.98px) {
  .people { grid-template-columns: 1fr; }
  .search { max-width: none; }
}
</style>
