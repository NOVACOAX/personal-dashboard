<script setup lang="ts">
import { refDebounced } from '@vueuse/core'
import type { Inbox, PersonRow } from '~/utils/people'

// People (people redesign §1): a wall of faces. Lately, Birthdays soon, then Everyone (A–Z, Most photos or Recent);
// the to-dos shrink to one line that opens the Review page. Searching shows only matching faces.
useHead({ title: 'People' })
const route = useRoute()
const router = useRouter()
const SORTS = [{ id: 'az', label: 'A–Z' }, { id: 'photos', label: 'Most photos' }, { id: 'seen', label: 'Recent' }]
const sort = computed(() => (['photos', 'seen'].includes(String(route.query.sort)) ? String(route.query.sort) : 'az'))
const setSort = (v: string) => router.replace({ query: { ...route.query, sort: v === 'az' ? undefined : v } })
const q = ref(typeof route.query.q === 'string' ? route.query.q : '')
const debounced = refDebounced(q, 200)

const opts = { server: false, lazy: true } as const
const { data: list, error: listError } = useFetch<{ people: PersonRow[] }>('/api/persons', { ...opts, query: computed(() => ({ sort: sort.value, q: debounced.value })) })
const { data: inbox } = useFetch<Inbox>('/api/persons/inbox', opts)
const { data: addable } = useFetch<{ total: number }>('/api/persons/contacts', { ...opts, query: { q: '' } })
const now = new Date()
const searching = computed(() => debounced.value.trim() !== '')
const everyone = computed(() => (list.value?.people ?? []).filter(p => searching.value || !p.isMe))
const lately = computed(() => searching.value ? [] : latelyOf(list.value?.people ?? [], now))
const birthdays = computed(() => searching.value ? [] : birthdaysSoon(list.value?.people ?? [], now))
const review = computed(() => {
  const faces = inbox.value?.faces.length ?? 0
  const links = inbox.value?.suggestions.filter(s => s.kind === 'link').length ?? 0
  const others = (inbox.value?.suggestions.length ?? 0) - links
  const parts = [
    faces ? `${faces} face${faces === 1 ? '' : 's'} to name` : '',
    links ? `${links} link${links === 1 ? '' : 's'} to check` : '',
    others ? `${others} suggestion${others === 1 ? '' : 's'}` : '',
    addable.value?.total ? `${addable.value.total} contact${addable.value.total === 1 ? '' : 's'} not on People` : '',
  ].filter(Boolean)
  return { first: parts[0] ?? '', rest: parts.slice(1), faces: (inbox.value?.faces ?? []).slice(0, 3) }
})
</script>

<template>
  <div class="wrap people-page">
    <div class="head">
      <h1>People</h1>
      <UiInput v-model="q" type="search" placeholder="Search people" aria-label="Search people" class="search" />
    </div>

    <NuxtLink v-if="review.first && !searching" to="/people/review" class="review">
      <span class="stack" aria-hidden="true">
        <span v-for="f in review.faces" :key="f.immichId" class="mini"><ImgTile :src="`/api/images/immich-person/${f.immichId}`" /></span>
      </span>
      <span class="what"><b>{{ review.first }}</b><span v-for="r in review.rest" :key="r" class="muted"> · {{ r }}</span></span>
      <span class="go">Review</span>
    </NuxtLink>

    <LoadState :ready="!!list" :failed="!!listError" what="people">
      <section v-if="lately.length" class="sec" aria-labelledby="lately-h">
        <div class="sec-h"><h2 id="lately-h">Lately</h2><span class="muted">seen in the last 30 days</span></div>
        <div class="lately">
          <PeopleFaceTile v-for="p in lately" :key="p.id" :person="p" size="big" :sub="seenShort(p.lastSeenAt, now)" />
        </div>
      </section>

      <section v-if="birthdays.length" class="sec" aria-labelledby="bdays-h">
        <div class="sec-h"><h2 id="bdays-h">Birthdays soon</h2></div>
        <ul class="bdays">
          <li v-for="b in birthdays" :key="b.person.id">
            <NuxtLink :to="`/people/${b.person.id}`" class="bday">
              <span class="mini big"><ImgTile :src="b.person.hasFace ? `/api/persons/${b.person.id}/face` : null" :letter="initialsOf(b.person.name)" /></span>
              <span class="bday-t"><b>{{ b.person.name }}</b><small :class="{ soon: b.days <= 1 }">{{ b.label }}</small></span>
            </NuxtLink>
          </li>
        </ul>
      </section>

      <section class="sec" aria-labelledby="all-h">
        <div class="sec-h">
          <h2 id="all-h">{{ searching ? 'Found' : 'Everyone' }}</h2><span class="muted">{{ everyone.length }}</span>
          <span class="sp" />
          <Segmented v-if="!searching" :model-value="sort" :options="SORTS" aria-label="Sort" small @update:model-value="setSort" />
        </div>
        <EmptyState v-if="!everyone.length && !searching" title="No people yet" text="Faces you name in Immich appear here by themselves; add others from your contacts under Review." />
        <p v-else-if="!everyone.length" class="m-0 text-[13px] text-muted-foreground">No one called that.</p>
        <div v-else class="grid-all">
          <PeopleFaceTile v-for="p in everyone" :key="p.id" :person="p" :sub="sort === 'photos' && p.photos ? `${p.photos.toLocaleString('en-GB')} photos` : p.lastSeenAt ? `Seen ${seenShort(p.lastSeenAt, now)}` : (p.relation ?? '')" />
        </div>
      </section>
    </LoadState>
  </div>
</template>

<style scoped>
.people-page { gap: 28px; }
.head { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
.head h1 { flex: 1; margin: 0; }
.search { flex: 0 1 280px; }
.muted { color: var(--text-muted); font-size: 13px; font-weight: 400; }
.review { display: flex; align-items: center; gap: 12px; padding: 10px 12px 10px 14px; border: 1px solid var(--line); border-radius: 12px; background: var(--panel); color: inherit; text-decoration: none; }
.review:hover { border-color: var(--line2); }
.review:focus-visible { outline: 2px solid var(--c-photo); outline-offset: 2px; }
.stack { display: flex; flex: none; }
.mini { display: block; width: 28px; aspect-ratio: 1; border-radius: 30%; overflow: hidden; border: 2px solid var(--panel); margin-left: -8px; }
.mini:first-child { margin-left: 0; }
.mini :deep(.imgtile) { border: 0; border-radius: 0; }
.mini.big { width: 40px; border: 0; margin: 0; flex: none; }
.what { flex: 1; min-width: 0; }
.go { flex: none; padding: 6px 12px; border: 1px solid var(--line2); border-radius: 8px; font-weight: 500; font-size: 13px; }
.sec { display: flex; flex-direction: column; gap: 12px; }
.sec-h { display: flex; align-items: baseline; gap: 8px; }
.sec-h h2 { margin: 0; font-size: 15px; font-weight: 600; }
.sp { flex: 1; }
.lately { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 16px; }
.bdays { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 10px; }
.bday { display: flex; align-items: center; gap: 10px; padding: 8px 14px 8px 8px; border: 1px solid var(--line); border-radius: 12px; background: var(--panel); color: inherit; text-decoration: none; }
.bday:hover { border-color: var(--line2); }
.bday-t { display: flex; flex-direction: column; line-height: 1.3; }
.bday-t b { font-weight: 500; }
.bday-t small { color: var(--c-photo); font-weight: 500; font-size: 12.5px; }
.grid-all { display: grid; grid-template-columns: repeat(10, minmax(0, 1fr)); gap: 20px 14px; }
@media (max-width: 1100px) {
  .grid-all { grid-template-columns: repeat(7, minmax(0, 1fr)); }
}
@media (max-width: 859.98px) {
  .people-page { gap: 22px; }
  .search { flex: 1 1 100%; }
  .lately { display: flex; overflow-x: auto; gap: 12px; padding-bottom: 4px; scroll-snap-type: x mandatory; }
  .lately > * { flex: 0 0 128px; scroll-snap-align: start; }
  .bdays { flex-direction: column; }
  .grid-all { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px 10px; }
  .review { min-height: 52px; }
}
</style>
