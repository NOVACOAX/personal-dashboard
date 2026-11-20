<script setup lang="ts">
// Add a physical book: search Open Library through the server, then Add or Want; or add it by hand.
type Hit = { key: string; title: string; authors: string[]; year: number | null; pages: number | null; coverId: number | null }
const emit = defineEmits<{ added: [] }>()
const errorOf = (e: unknown) => (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? String(e)

const q = ref('')
const hits = ref<Hit[] | null>(null)
const busy = ref(false)
const msg = ref('')
async function find() {
  if (q.value.trim().length < 2) return
  busy.value = true
  msg.value = ''
  try { hits.value = await $fetch<Hit[]>('/api/openlibrary/search', { query: { q: q.value.trim() } }) } catch (e) { msg.value = errorOf(e) } finally { busy.value = false }
}
async function add(h: Hit, status: 'not-started' | 'want') {
  busy.value = true
  try {
    await $fetch('/api/books', { method: 'POST', body: { source: 'physical', title: h.title, authors: h.authors.slice(0, 5), year: h.year, pages: h.pages, openLibraryKey: h.key, coverId: h.coverId, status } })
    msg.value = `Added ${h.title}${status === 'want' ? ' to Want to read' : ''}`
    emit('added')
  } catch (e) { msg.value = errorOf(e) } finally { busy.value = false }
}

const byHand = ref(false)
const form = reactive({ title: '', authors: '', pages: null as number | null, year: null as number | null })
async function addByHand() {
  busy.value = true
  try {
    await $fetch('/api/books', { method: 'POST', body: {
      source: 'physical', title: form.title.trim(), authors: form.authors.split(',').map(a => a.trim()).filter(Boolean),
      pages: form.pages || null, year: form.year || null,
    } })
    msg.value = `Added ${form.title.trim()}`
    Object.assign(form, { title: '', authors: '', pages: null, year: null })
    byHand.value = false
    emit('added')
  } catch (e) { msg.value = errorOf(e) } finally { busy.value = false }
}
</script>

<template>
  <div class="add">
    <form class="row" role="search" @submit.prevent="find">
      <input v-model="q" type="search" placeholder="Search Open Library" aria-label="Search Open Library" style="flex: 1; min-width: 0">
      <button type="submit" class="btn" :disabled="busy">Search</button>
    </form>
    <p v-if="msg" class="msg" role="status">{{ msg }}</p>
    <p v-if="hits && !hits.length" class="card-wait">Nothing found on Open Library.</p>
    <ul v-else-if="hits" class="hits">
      <li v-for="h in hits" :key="h.key">
        <span class="cv"><ImgTile :src="h.coverId ? `/api/images/openlibrary/${h.coverId}` : null" :letter="h.title" /></span>
        <span class="nm"><b>{{ h.title }}</b><small>{{ [h.authors.join(', '), h.year, h.pages ? `${h.pages} pages` : null].filter(Boolean).join(' · ') }}</small></span>
        <span class="acts">
          <button type="button" class="btn" :disabled="busy" @click="add(h, 'not-started')">Add</button>
          <button type="button" class="btn" :disabled="busy" @click="add(h, 'want')">Want</button>
        </span>
      </li>
    </ul>
    <button v-if="!byHand" type="button" class="link" @click="byHand = true">Not found? Add it by hand</button>
    <form v-else class="hand" @submit.prevent="addByHand">
      <label>Title <input v-model="form.title" required maxlength="300"></label>
      <label>Authors <input v-model="form.authors" placeholder="Comma between names"></label>
      <div class="two">
        <label>Pages <input v-model.number="form.pages" type="number" min="1"></label>
        <label>Year <input v-model.number="form.year" type="number" min="0" max="3000"></label>
      </div>
      <div class="row">
        <button type="submit" class="btn" :disabled="busy || !form.title.trim()">Add book</button>
        <button type="button" class="btn" @click="byHand = false">Cancel</button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.add { display: flex; flex-direction: column; gap: 10px; }
.row { display: flex; gap: 8px; align-items: center; }
.msg { margin: 0; font-size: 12.5px; color: var(--text-muted); }
.hits { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.hits li { display: grid; grid-template-columns: 30px minmax(0, 1fr) auto; gap: 10px; align-items: center; }
.cv { width: 30px; height: 44px; display: block; }
.nm { display: flex; flex-direction: column; min-width: 0; }
.nm b { font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nm small { color: var(--text-muted); font-size: 12px; }
.acts { display: flex; gap: 6px; }
.acts .btn { min-height: 30px; padding: 3px 10px; }
.link { background: none; border: 0; color: var(--c-read); cursor: pointer; padding: 0; font: inherit; text-align: left; min-height: 0; }
.hand { display: flex; flex-direction: column; gap: 8px; }
.hand label { display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: var(--text-muted); }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
</style>
