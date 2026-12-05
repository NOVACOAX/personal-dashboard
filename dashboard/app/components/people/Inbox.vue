<script setup lang="ts">
import type { ContactHit, Inbox, InboxSuggestion } from '~/utils/people'

// The People page's to-dos (spec §10.1; on the Review page since the redesign, opened when `open`): Add from contacts, Faces to name and Suggestions, each with its count,
// folded until opened, and left out when empty.
const props = defineProps<{ inbox: Inbox | null; contactsToAdd: number; open?: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const sections = computed(() => inboxSections(props.inbox, props.contactsToAdd))
const busy = ref(false)

async function add(h: ContactHit) {
  busy.value = true
  try {
    const r = await $fetch<{ id: number }>('/api/persons', { method: 'POST', body: { contact: h.resourceName } })
    await navigateTo(`/people/${r.id}`)
  } catch (e) { notify('error', errorText(e)) } finally { busy.value = false }
}
async function accept(s: InboxSuggestion, keep?: 'contact' | 'immich') {
  busy.value = true
  try {
    const r = await $fetch<{ immich?: string }>('/api/persons/suggestions/accept', { method: 'POST', body: { key: s.key, ...(keep ? { keep } : {}) } })
    notify(r.immich === 'refused' ? 'error' : 'ok', r.immich === 'refused' ? "Linked. Immich refused the name: its key can't rename people" : s.kind === 'link' ? 'Linked' : 'Added')
    emit('changed')
  } catch (e) { notify('error', errorText(e)) } finally { busy.value = false }
}
async function dismiss(s: InboxSuggestion) {
  busy.value = true
  try {
    await $fetch('/api/persons/suggestions/dismiss', { method: 'POST', body: { key: s.key } })
    emit('changed')
  } catch (e) { notify('error', errorText(e)) } finally { busy.value = false }
}
const faceNamed = () => emit('changed')
</script>

<template>
  <div v-if="sections.length" class="inbox">
    <details v-for="s in sections" :key="s.id" class="sec" :open="open && s.id !== 'add' ? true : undefined">
      <summary><span>{{ s.title }}</span><span class="count">{{ s.count }}</span></summary>
      <div class="body">
        <PeopleContactSearch v-if="s.id === 'add'" label="Search your contacts" :busy="busy" @pick="add" />
        <div v-else-if="s.id === 'faces'" class="faces-grid">
          <PeopleFaceToName v-for="f in inbox!.faces" :key="f.immichId" :face="f" @done="faceNamed" />
        </div>
        <ul v-else class="sugs">
          <li v-for="g in inbox!.suggestions" :key="g.key">
            <span class="txt">{{ g.text }}<small v-if="g.contactDetail"> · {{ g.contactDetail }}</small></span>
            <span class="acts">
              <template v-if="g.kind === 'link' && g.names">
                <UiButton size="sm" :disabled="busy" @click="accept(g, 'contact')">Link as {{ g.names.contact }}</UiButton>
                <UiButton size="sm" variant="outline" :disabled="busy" @click="accept(g, 'immich')">Link as {{ g.names.immich }}</UiButton>
              </template>
              <UiButton v-else size="sm" :disabled="busy" @click="accept(g)">{{ g.kind === 'link' ? 'Link' : 'Add' }}</UiButton>
              <UiButton size="sm" variant="ghost" :disabled="busy" @click="dismiss(g)">Dismiss</UiButton>
            </span>
          </li>
        </ul>
      </div>
    </details>
  </div>
</template>

<style scoped>
.inbox { display: flex; flex-direction: column; gap: 8px; }
.sec { border: 1px solid var(--line); border-radius: 10px; background: var(--panel); }
.sec summary { display: flex; align-items: center; gap: 8px; padding: 12px 14px; cursor: pointer; font-weight: 500; list-style: none; min-height: 44px; }
.sec summary::-webkit-details-marker { display: none; }
.sec summary::before { content: '›'; color: var(--text-muted); transition: transform 0.15s; display: inline-block; width: 10px; }
.sec[open] summary::before { transform: rotate(90deg); }
.count { color: var(--text-muted); font-weight: 400; font-variant-numeric: tabular-nums; }
.body { padding: 0 14px 14px; }
.faces-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 10px; }
.sugs { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.sugs li { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 6px 0; border-bottom: 1px solid var(--line); }
.sugs li:last-child { border-bottom: 0; }
.txt { min-width: 0; overflow-wrap: anywhere; }
.txt small { color: var(--text-muted); font-size: 12.5px; }
.acts { display: flex; gap: 6px; flex-wrap: wrap; }
@media (max-width: 859.98px) {
  .faces-grid { grid-template-columns: 1fr; }
  .acts :deep(button) { min-height: 44px; }
}
</style>
