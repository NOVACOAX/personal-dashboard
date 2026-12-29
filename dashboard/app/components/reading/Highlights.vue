<script setup lang="ts">
import type { BookHighlight, HighlightColor } from '~~/shared/types/books'

// Highlights on passages: add, edit and delete; each has a quote (in a serif face), page, chapter, colour and note.
// `journal`: the book's send-to-journal switch when Chirp Journal is connected, else null (no switches shown).
const props = defineProps<{ bookId: number; highlights: BookHighlight[]; journal?: { auto: boolean } | null }>()
const emit = defineEmits<{ changed: [] }>()
const COLORS: { id: HighlightColor; css: string; label: string }[] = [
  { id: 'amber', css: 'var(--c-read)', label: 'Amber' }, { id: 'green', css: 'var(--c-music)', label: 'Green' },
  { id: 'pink', css: 'var(--c-photo)', label: 'Pink' }, { id: 'blue', css: 'var(--c-water)', label: 'Blue' },
]
const colorOf = (c: HighlightColor | null) => COLORS.find(x => x.id === c)?.css ?? 'var(--c-read)'

type Draft = { quote: string; page: number | null; chapter: string; color: HighlightColor; note: string }
const blank = (): Draft => ({ quote: '', page: null, chapter: '', color: 'amber', note: '' })
const editing = ref<number | 'new' | null>(null)
const draft = reactive<Draft>(blank())
function edit(h: BookHighlight | null) {
  Object.assign(draft, h ? { quote: h.quote, page: h.page, chapter: h.chapter ?? '', color: h.color ?? 'amber', note: h.note ?? '' } : blank())
  editing.value = h ? h.id : 'new'
}
async function save() {
  const body = { quote: draft.quote.trim(), page: draft.page || null, chapter: draft.chapter.trim() || null, color: draft.color, note: draft.note.trim() || null }
  try {
    if (editing.value === 'new') await $fetch(`/api/books/${props.bookId}/highlights`, { method: 'POST', body })
    else await $fetch(`/api/books/${props.bookId}/highlights/${editing.value}`, { method: 'PATCH', body })
    editing.value = null
    emit('changed')
  } catch (e) { notify('error', errorText(e)) }
}
// The item asked about stays set while the dialog closes: its close (cancel) and Delete fire on the same click,
// and clearing it on close made Delete find nothing.
const confirming = ref<BookHighlight | null>(null)
const asking = ref(false)
function ask(x: BookHighlight) { confirming.value = x; asking.value = true }
async function remove() {
  const h = confirming.value
  asking.value = false
  if (!h) return
  const url = `/api/books/${props.bookId}/highlights/${h.id}`
  try {
    await $fetch(url, { method: 'DELETE' })
    notify('ok', 'Highlight deleted', {
      undo: async () => {
        try { await $fetch(`${url}/restore`, { method: 'POST' }); emit('changed') } catch (e) { notify('error', errorText(e)) }
      },
    })
    emit('changed')
  } catch (e) { notify('error', errorText(e)) }
}
const meta = (h: BookHighlight) => [h.page !== null ? `Page ${h.page}` : null, h.chapter ? `chapter ${h.chapter}` : null, fmtDayMonth(localDateOf(h.createdAt))].filter(Boolean).join(' · ')
</script>

<template>
  <div class="hl">
    <form v-if="editing !== null" class="form" @submit.prevent="save">
      <label>Quote <UiTextarea v-model="draft.quote" rows="3" required maxlength="10000" /></label>
      <div class="three">
        <label>Page <UiInput v-model.number="draft.page" type="number" min="0" /></label>
        <label>Chapter <UiInput v-model="draft.chapter" maxlength="200" /></label>
        <fieldset class="colors"><legend>Colour</legend>
          <label v-for="c in COLORS" :key="c.id" class="sw" :title="c.label">
            <input v-model="draft.color" type="radio" :value="c.id" name="hl-color"><i :style="{ background: c.css }" /><span class="sr">{{ c.label }}</span>
          </label>
        </fieldset>
      </div>
      <label>Note <UiTextarea v-model="draft.note" rows="2" maxlength="10000" placeholder="Optional" /></label>
      <div class="row">
        <UiButton type="submit" variant="outline" :disabled="!draft.quote.trim()">Save highlight</UiButton>
        <UiButton type="button" variant="ghost" @click="editing = null">Cancel</UiButton>
      </div>
    </form>
    <UiButton v-else type="button" variant="outline" class="add" @click="edit(null)">Add a highlight</UiButton>
    <p v-if="!highlights.length && editing === null" class="m-0 text-[13px] text-muted-foreground">No highlights yet. Type one in with its page number; your reader app will add them later too.</p>
    <article v-for="h in highlights" :key="h.id" class="quote" :style="{ borderColor: colorOf(h.color) }">
      <blockquote>{{ h.quote }}</blockquote>
      <p v-if="h.note" class="note">{{ h.note }}</p>
      <div class="foot">
        <small>{{ meta(h) }}</small>
        <span class="right">
          <ReadingJournalSwitch v-if="journal" :item="h" :book-auto="journal.auto" :url="`/api/books/${bookId}/highlights/${h.id}`" what="highlight" @changed="emit('changed')" />
          <span class="acts"><UiButton type="button" variant="link" class="link h-auto p-0" @click="edit(h)">Edit</UiButton><UiButton type="button" variant="link" class="link h-auto p-0" @click="ask(h)">Delete</UiButton></span>
        </span>
      </div>
    </article>
    <ReadingConfirmDelete :open="asking" what="highlight" :preview="confirming?.quote ?? ''" @confirm="remove" @cancel="asking = false" />
  </div>
</template>

<style scoped>
.hl { display: flex; flex-direction: column; gap: 10px; }
.add { align-self: flex-start; }
.form { display: flex; flex-direction: column; gap: 8px; background: var(--panel2); border-radius: 8px; padding: 12px; }
.form label { display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: var(--text-muted); }
.three { display: grid; grid-template-columns: 90px 1fr auto; gap: 8px; align-items: end; }
.colors { border: 0; padding: 0; margin: 0; display: flex; gap: 6px; align-items: center; }
.colors legend { font-size: 12px; color: var(--text-muted); padding: 0; margin-bottom: 3px; }
.sw { flex-direction: row !important; cursor: pointer; }
.sw input { position: absolute; opacity: 0; }
.sw i { width: 22px; height: 22px; border-radius: 50%; display: inline-block; border: 2px solid transparent; }
.sw input:checked + i { border-color: var(--text); }
.sw input:focus-visible + i { outline: 2px solid var(--brand); outline-offset: 2px; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.row { display: flex; gap: 8px; }
.quote { border-left: 3px solid; padding: 4px 0 4px 12px; display: flex; flex-direction: column; gap: 4px; }
blockquote { margin: 0; font-family: Georgia, 'Iowan Old Style', 'Times New Roman', serif; font-size: 15px; line-height: 1.5; white-space: pre-line; }
.note { margin: 0; color: var(--soft); font-size: 13px; }
.foot { display: flex; justify-content: space-between; gap: 4px 8px; align-items: center; flex-wrap: wrap; }
/* The journal switch and the actions move together, kept to the right. */
.foot .right { display: inline-flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 4px 12px; margin-left: auto; }
small { color: var(--text-muted); font-size: 12px; }
.acts { display: flex; gap: 10px; }
.link { background: none; border: 0; padding: 0; color: var(--text-muted); cursor: pointer; font: inherit; font-size: 12px; min-height: 0; }
.link:hover { color: var(--text); }
.acts { font-size: 12px; color: var(--text-muted); }
</style>
