<script setup lang="ts">
import type { JournalFields } from '~~/shared/types/books'

// One note's or highlight's switch to Chirp Journal: on or off (its own value, else the book's), with
// "Follows the book" to drop its own value, and where it stands: in the journal, not sent yet, edited in Chirp.
// Optimistic: the switch moves at once and goes back if the change fails.
const props = defineProps<{
  item: JournalFields
  /** The book's "Send to journal". */
  bookAuto: boolean
  /** The item's PATCH route. */
  url: string
  /** "note" or "highlight", for the switch's name. */
  what: string
}>()
const emit = defineEmits<{ changed: [] }>()

const mine = ref<boolean | null | undefined>(undefined)
watch(() => props.item.journal, () => { mine.value = undefined })
const journal = computed(() => (mine.value === undefined ? props.item.journal : mine.value))
const on = computed(() => journal.value ?? props.bookAuto)
const busy = ref(false)

async function set(next: boolean | null) {
  const before = mine.value
  mine.value = next
  busy.value = true
  try {
    await $fetch(props.url, { method: 'PATCH', body: { journal: next } })
    emit('changed')
  } catch (e) {
    mine.value = before
    notify('error', errorText(e))
  } finally {
    busy.value = false
  }
}

const state = computed(() => {
  if (props.item.journalState === 'edited-in-chirp') return { text: 'Edited in Chirp', title: 'Changed in Chirp Journal, so the dashboard leaves this entry alone.' }
  if (!on.value) return null
  // A switch just moved shows as waiting until the push answers.
  if (mine.value !== undefined || props.item.journalState !== 'sent') return { text: 'Not sent yet', title: props.item.journalError ?? 'Goes to your journal in a moment.' }
  return { text: 'In your journal', title: '' }
})
</script>

<template>
  <span class="jsw">
    <UiSwitch
      :model-value="on" :disabled="busy || item.journalState === 'edited-in-chirp'" class="scale-75"
      :aria-label="`Send this ${what} to your journal`" @update:model-value="v => set(!!v)"
    />
    <span v-if="state" class="st" :class="{ edited: item.journalState === 'edited-in-chirp' }" :title="state.title || undefined">{{ state.text }}</span>
    <UiButton v-if="journal !== null && item.journalState !== 'edited-in-chirp'" type="button" variant="link" class="follow h-auto p-0" :disabled="busy" @click="set(null)">Follows the book</UiButton>
  </span>
</template>

<style scoped>
.jsw { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
.st { font-size: 12px; color: var(--text-muted); white-space: nowrap; }
.st.edited { color: var(--c-journal); }
.follow { background: none; border: 0; color: var(--text-muted); font: inherit; font-size: 12px; min-height: 0; text-decoration: underline; }
.follow:hover { color: var(--text); }
</style>
