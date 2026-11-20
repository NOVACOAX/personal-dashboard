<script setup lang="ts">
import type { BookHighlight, HighlightColor } from '~~/shared/types/books'

// Highlights on passages: add, edit and delete; each has a quote (in a serif face), page, chapter, colour and note.
const props = defineProps<{ bookId: number; highlights: BookHighlight[] }>()
const emit = defineEmits<{ changed: [] }>()
const COLORS: { id: HighlightColor; css: string; label: string }[] = [
  { id: 'amber', css: 'var(--c-read)', label: 'Amber' }, { id: 'green', css: 'var(--c-music)', label: 'Green' },
  { id: 'pink', css: 'var(--c-photo)', label: 'Pink' }, { id: 'blue', css: 'var(--c-water)', label: 'Blue' },
]
const colorOf = (c: HighlightColor | null) => COLORS.find(x => x.id === c)?.css ?? 'var(--c-read)'
const errorOf = (e: unknown) => (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? String(e)

type Draft = { quote: string; page: number | null; chapter: string; color: HighlightColor; note: string }
const blank = (): Draft => ({ quote: '', page: null, chapter: '', color: 'amber', note: '' })
const editing = ref<number | 'new' | null>(null)
const draft = reactive<Draft>(blank())
const error = ref('')
function edit(h: BookHighlight | null) {
  Object.assign(draft, h ? { quote: h.quote, page: h.page, chapter: h.chapter ?? '', color: h.color ?? 'amber', note: h.note ?? '' } : blank())
  editing.value = h ? h.id : 'new'
  error.value = ''
}
async function save() {
  const body = { quote: draft.quote.trim(), page: draft.page || null, chapter: draft.chapter.trim() || null, color: draft.color, note: draft.note.trim() || null }
  try {
    if (editing.value === 'new') await $fetch(`/api/books/${props.bookId}/highlights`, { method: 'POST', body })
    else await $fetch(`/api/books/${props.bookId}/highlights/${editing.value}`, { method: 'PATCH', body })
    editing.value = null
    emit('changed')
  } catch (e) { error.value = errorOf(e) }
}
const confirming = ref<number | null>(null)
async function remove(h: BookHighlight) {
  confirming.value = null
  try {
    await $fetch(`/api/books/${props.bookId}/highlights/${h.id}`, { method: 'DELETE' })
    emit('changed')
  } catch (e) { error.value = errorOf(e) }
}
const meta = (h: BookHighlight) => [h.page !== null ? `Page ${h.page}` : null, h.chapter ? `chapter ${h.chapter}` : null, fmtDayMonth(localDateOf(h.createdAt))].filter(Boolean).join(' · ')
</script>

<template>
  <div class="hl">
    <form v-if="editing !== null" class="form" @submit.prevent="save">
      <label>Quote <textarea v-model="draft.quote" rows="3" required maxlength="10000" /></label>
      <div class="three">
        <label>Page <input v-model.number="draft.page" type="number" min="0"></label>
        <label>Chapter <input v-model="draft.chapter" maxlength="200"></label>
        <fieldset class="colors"><legend>Colour</legend>
          <label v-for="c in COLORS" :key="c.id" class="sw" :title="c.label">
            <input v-model="draft.color" type="radio" :value="c.id" name="hl-color"><i :style="{ background: c.css }" /><span class="sr">{{ c.label }}</span>
          </label>
        </fieldset>
      </div>
      <label>Note <textarea v-model="draft.note" rows="2" maxlength="10000" placeholder="Optional" /></label>
      <div class="row">
        <button type="submit" class="btn" :disabled="!draft.quote.trim()">Save highlight</button>
        <button type="button" class="btn" @click="editing = null">Cancel</button>
      </div>
    </form>
    <button v-else type="button" class="btn add" @click="edit(null)">Add a highlight</button>
    <p v-if="error" class="err" role="alert">{{ error }}</p>
    <p v-if="!highlights.length && editing === null" class="card-wait">No highlights yet. Type one in with its page number; your reader app will add them later too.</p>
    <article v-for="h in highlights" :key="h.id" class="quote" :style="{ borderColor: colorOf(h.color) }">
      <blockquote>{{ h.quote }}</blockquote>
      <p v-if="h.note" class="note">{{ h.note }}</p>
      <div class="foot">
        <small>{{ meta(h) }}</small>
        <span v-if="confirming === h.id" class="acts">Delete it? <button type="button" class="link bad" @click="remove(h)">Delete</button><button type="button" class="link" @click="confirming = null">Keep</button></span>
        <span v-else class="acts"><button type="button" class="link" @click="edit(h)">Edit</button><button type="button" class="link" @click="confirming = h.id">Delete</button></span>
      </div>
    </article>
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
.foot { display: flex; justify-content: space-between; gap: 8px; align-items: center; }
small { color: var(--text-muted); font-size: 12px; }
.acts { display: flex; gap: 10px; }
.link { background: none; border: 0; padding: 0; color: var(--text-muted); cursor: pointer; font: inherit; font-size: 12px; min-height: 0; }
.link:hover { color: var(--text); }
.link.bad { color: var(--bad); }
.acts { font-size: 12px; color: var(--text-muted); }
.err { color: var(--bad); margin: 0; font-size: 12.5px; }
</style>
