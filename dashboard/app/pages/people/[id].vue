<script setup lang="ts">
import { ChevronLeft } from 'lucide-vue-next'
import type { Profile } from '~/utils/people'

// A profile, built around photos together (people redesign §2): the hero, the strip of photos per month, the photos
// (by month and place), and beside them the contact, their people and the calendar events together.
const route = useRoute()
const id = computed(() => Number(route.params.id))
const opts = { server: false, lazy: true } as const
const { data: profile, error, refresh } = useFetch<Profile>(() => `/api/persons/${id.value}`, opts)
const { data: settings } = useFetch<{ sendDefaults: Record<string, boolean> }>('/api/settings/people', opts)
useHead({ title: () => profile.value?.name ?? 'Person' })

const editing = ref(false)
const picking = ref(false)
const linking = ref(false)
const faceVersion = ref(0)
const filter = ref<{ month?: string; year?: number }>({})
watch(id, () => { editing.value = false; filter.value = {} })
const notFound = computed(() => (error.value as { statusCode?: number } | null)?.statusCode === 404)
const photos = computed(() => profile.value?.together?.photos ? profile.value.together : null)
const changed = () => refresh()
const photoChanged = async () => { faceVersion.value++; await refresh() }
</script>

<template>
  <div class="wrap">
    <NuxtLink to="/people" class="back"><ChevronLeft :size="16" aria-hidden="true" />People</NuxtLink>
    <EmptyState v-if="notFound" title="No one here" text="This profile was removed from People, or never existed." />
    <LoadState v-else :ready="!!profile" :failed="!!error" what="this profile">
      <PeopleProfileHeader
        :profile="profile!" :editing="editing" :face-version="faceVersion"
        @edit="editing = !editing" @photo="picking = true" @link="linking = true" @changed="changed"
      />
      <PeopleTogetherStrip
        v-if="photos" v-model="filter" :per-month="photos.perMonth" :total="photos.photos" :first="photos.first" :last="photos.last"
      />
      <div class="cols" :class="{ solo: !photos }">
        <PeoplePhotoGrid v-if="photos" :person-id="profile!.id" :total="photos.photos" :places="profile!.seen.places" :filter="filter" />
        <div class="aside">
          <PeopleContactCard :profile="profile!" :editing="editing" :send-defaults="settings?.sendDefaults ?? {}" @changed="changed" @link="linking = true" />
          <PeopleRelationsCard :profile="profile!" :editing="editing" @changed="changed" />
          <PeopleSeenCard v-if="profile!.seen.events.length" :events="profile!.seen.events" />
        </div>
      </div>
      <PeopleLinkDialog v-if="profile!.links.contact !== 'linked'" v-model:open="linking" :profile="profile!" @linked="changed" />
      <PeoplePhotoPicker v-model:open="picking" :profile="profile!" :send-default="settings?.sendDefaults.photo ?? false" @changed="photoChanged" />
    </LoadState>
  </div>
</template>

<style scoped>
.back { display: inline-flex; align-items: center; gap: 2px; color: var(--text-muted); font-size: 13px; text-decoration: none; width: fit-content; min-height: 32px; }
.back:hover { color: var(--text); }
.cols { display: grid; grid-template-columns: minmax(0, 8fr) minmax(0, 4fr); gap: var(--gap); align-items: start; }
.aside { display: flex; flex-direction: column; gap: var(--gap); min-width: 0; }
.cols.solo { grid-template-columns: minmax(0, 1fr); }
.cols.solo .aside { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); align-items: start; }
@media (max-width: 859.98px) {
  .back { min-height: 44px; }
  .cols { grid-template-columns: minmax(0, 1fr); }
}
</style>
