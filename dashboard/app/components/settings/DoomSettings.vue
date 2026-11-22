<script setup lang="ts">
type Entry = { label: string; bundleIds: string; domains: string }
type Saved = { list: { label: string; bundleIds: string[]; domains: string[] }[]; limitMin: number }

const { data: saved, refresh } = await useFetch<Saved>('/api/settings/doom-list')
const limitMin = ref(saved.value?.limitMin ?? 60)
// Bundle ids and domains are edited as comma-separated text.
const entries = ref<Entry[]>((saved.value?.list ?? []).map(e => ({ label: e.label, bundleIds: e.bundleIds.join(', '), domains: e.domains.join(', ') })))

const split = (text: string) => text.split(/[,\s]+/).map(s => s.trim()).filter(Boolean)
const add = () => entries.value.push({ label: '', bundleIds: '', domains: '' })
const remove = (i: number) => entries.value.splice(i, 1)

async function save() {
  try {
    const body = { limitMin: Number(limitMin.value), list: entries.value.map(e => ({ label: e.label.trim(), bundleIds: split(e.bundleIds), domains: split(e.domains) })) }
    await $fetch('/api/settings/doom-list', { method: 'PUT', body })
    await refresh()
    notify('ok', 'Doom-scrolling list saved')
  } catch (e) { notify('error', errorText(e)) }
}
</script>

<template>
  <form class="st-block" @submit.prevent="save">
    <p class="st-help">
      The apps and sites that count as doom-scrolling on Today. An iPhone app is matched by its bundle id and a site by its domain
      (subdomains count too), so Instagram on the phone and instagram.com in Chrome add up under one name.
    </p>
    <div class="doom-head" aria-hidden="true"><span>Name</span><span>iPhone app bundle ids</span><span>Website domains</span><span /></div>
    <ul class="doom-list">
      <li v-for="(e, i) in entries" :key="i" class="doom-entry">
        <UiInput v-model="e.label" :aria-label="`Name, entry ${i + 1}`" maxlength="40" required placeholder="Name" />
        <UiInput v-model="e.bundleIds" :aria-label="`Bundle ids for ${e.label || `entry ${i + 1}`}`" placeholder="com.example.app" autocomplete="off" spellcheck="false" />
        <UiInput v-model="e.domains" :aria-label="`Domains for ${e.label || `entry ${i + 1}`}`" placeholder="example.com" autocomplete="off" spellcheck="false" />
        <IconButton variant="ghost" icon="X" :label="`Remove ${e.label || `entry ${i + 1}`}`" @click="remove(i)" />
      </li>
    </ul>
    <p class="st-help">Separate several ids or domains with commas. Domains are plain names such as <code>x.com</code>, without https:// or a path.</p>
    <div class="st-form">
      <UiButton type="button" variant="outline" :disabled="entries.length >= 30" @click="add">Add an app or site</UiButton>
      <div class="st-field doom-limit">
        <UiLabel for="doom-limit">Daily limit (minutes)</UiLabel>
        <UiInput id="doom-limit" v-model.number="limitMin" type="number" min="5" max="600" step="1" required />
      </div>
      <UiButton type="submit">Save</UiButton>
    </div>
  </form>
</template>

<style scoped>
.doom-head, .doom-entry { display: grid; grid-template-columns: minmax(7rem, 1fr) minmax(0, 1.6fr) minmax(0, 1.6fr) 36px; gap: 8px; align-items: center; }
.doom-head { font-size: 12.5px; color: var(--text-muted); margin-bottom: -4px; }
.doom-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.doom-limit { flex: 0 1 11rem; }
@media (max-width: 859.98px) {
  .doom-head { display: none; }
  .doom-entry { grid-template-columns: minmax(0, 1fr) 44px; padding-bottom: 8px; border-bottom: 1px solid var(--line); }
  .doom-entry > :nth-child(1) { grid-column: 1; }
  .doom-entry > :nth-child(4) { grid-column: 2; grid-row: 1; }
  .doom-entry > :nth-child(2), .doom-entry > :nth-child(3) { grid-column: 1 / -1; }
}
</style>
