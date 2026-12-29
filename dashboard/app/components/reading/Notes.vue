<script setup lang="ts">
import type { BookNote } from '~~/shared/types/books'

// Free notes on a book, newest first.
// `journal`: the book's send-to-journal switch when Chirp Journal is connected, else null (no switches shown).
const props = defineProps<{ bookId: number; journal?: { auto: boolean } | null }>()
const { data: notes, refresh, error: loadError } = useFetch<BookNote[]>(() => `/api/books/${props.bookId}/notes`, { server: false, lazy: true })
// The book's switch moved: each note's state changes with it.
watch(() => props.journal?.auto, () => { void refresh() })
const text = ref('')
// The push to Chirp runs just after a change; look again once it has had a moment.
function refreshSoon() { void refresh(); setTimeout(() => { void refresh() }, 2500) }
async function add() {
  if (!text.value.trim()) return
  try {
    await $fetch(`/api/books/${props.bookId}/notes`, { method: 'POST', body: { text: text.value.trim() } })
    text.value = ''
    await refresh()
  } catch (e) { notify('error', errorText(e)) }
}
// The item asked about stays set while the dialog closes: its close (cancel) and Delete fire on the same click,
// and clearing it on close made Delete find nothing.
const confirming = ref<BookNote | null>(null)
const asking = ref(false)
function ask(x: BookNote) { confirming.value = x; asking.value = true }
async function remove() {
  const n = confirming.value
  asking.value = false
  if (!n) return
  const url = `/api/books/${props.bookId}/notes/${n.id}`
  try {
    await $fetch(url, { method: 'DELETE' })
    notify('ok', 'Note deleted', {
      undo: async () => {
        try { await $fetch(`${url}/restore`, { method: 'POST' }); await refresh() } catch (e) { notify('error', errorText(e)) }
      },
    })
    await refresh()
  } catch (e) { notify('error', errorText(e)) }
}
</script>

<template>
  <div class="notes">
    <form class="new" @submit.prevent="add">
      <UiTextarea v-model="text" rows="2" placeholder="Write a note…" aria-label="New note" maxlength="10000" />
      <UiButton type="submit" variant="outline" :disabled="!text.trim()">Add note</UiButton>
    </form>
    <LoadState :ready="!!notes" :failed="!!loadError && !notes" what="notes">
      <p v-if="!notes?.length" class="m-0 text-[13px] text-muted-foreground">No notes yet.</p>
      <ul v-else class="list">
        <li v-for="n in notes" :key="n.id">
          <div class="note-head">
            <small>{{ fmtShortDate(localDateOf(n.createdAt)) }}</small>
            <ReadingJournalSwitch v-if="journal" :item="n" :book-auto="journal.auto" :url="`/api/books/${bookId}/notes/${n.id}`" what="note" class="jr" @changed="refreshSoon" />
            <UiButton type="button" variant="link" class="note-del h-auto p-0" @click="ask(n)">Delete</UiButton>
          </div>
          <span>{{ n.text }}</span>
        </li>
      </ul>
    </LoadState>
    <ReadingConfirmDelete :open="asking" what="note" :preview="confirming?.text ?? ''" @confirm="remove" @cancel="asking = false" />
  </div>
</template>

<style scoped>
.notes { display: flex; flex-direction: column; gap: 10px; }
.new { display: flex; gap: 8px; align-items: flex-end; }
.new textarea { flex: 1; min-width: 0; }
.list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.list li { display: flex; flex-direction: column; gap: 2px; white-space: pre-line; }
small { color: var(--text-muted); font-size: 12px; }
.note-head { display: flex; justify-content: space-between; gap: 4px 8px; align-items: center; white-space: normal; flex-wrap: wrap; }
.note-head .jr { margin-left: auto; }
.note-del { background: none; border: 0; padding: 0; color: var(--text-muted); cursor: pointer; font: inherit; font-size: 12px; min-height: 0; }
.note-del:hover { color: var(--text); }
</style>
