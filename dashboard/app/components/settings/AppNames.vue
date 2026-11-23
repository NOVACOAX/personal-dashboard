<script setup lang="ts">
type App = { id: string; platform: string; name: string | null; manual: string | null; minutes30d: number }

// Name apps by hand: a hand-set name wins over the App Store's. Unnamed apps come first.
const { data, refresh } = await useFetch<{ apps: App[] }>('/api/settings/app-names')
const drafts = ref<Record<string, string>>({})
watch(data, (d) => {
  drafts.value = Object.fromEntries((d?.apps ?? []).map(a => [a.id, a.manual ?? '']))
}, { immediate: true })
const PLATFORMS: Record<string, string> = { ios: 'iPhone', macos: 'Mac', android: 'Android', androidtv: 'TV' }
const shown = (a: App) => a.manual ?? a.name

async function save(a: App) {
  const name = (drafts.value[a.id] ?? '').trim()
  try {
    await $fetch('/api/settings/app-names', { method: 'PUT', body: { id: a.id, name: name || null } })
    await refresh()
    notify('ok', name ? `Saved ${name}` : `Cleared the name for ${a.name ?? a.id}`)
  } catch (e) { notify('error', errorText(e)) }
}
</script>

<template>
  <div class="st-block">
    <p class="st-help">
      Apps used in the last 30 days. iPhone apps are named from the App Store (the US store, then the Kenyan one); give any
      app a name of your own here and it wins everywhere. Leave the field empty and save to go back to the store's name.
    </p>
    <p v-if="!data?.apps.length" class="st-help">No apps seen in the last 30 days.</p>
    <ul v-else class="an-list">
      <li v-for="a in data.apps" :key="a.id" class="an-row">
        <div class="an-app">
          <b v-if="shown(a)">{{ shown(a) }}</b><span v-else class="an-unnamed">Unnamed</span>
          <span class="an-meta">{{ PLATFORMS[a.platform] ?? a.platform }} · {{ fmtMinutes(a.minutes30d) }} in 30 days</span>
          <code class="an-id">{{ a.id }}</code>
        </div>
        <form class="an-form" @submit.prevent="save(a)">
          <UiInput v-model="drafts[a.id]" :aria-label="`Name for ${a.id}`" maxlength="80" :placeholder="a.name ?? 'Name this app'" autocomplete="off" />
          <UiButton type="submit" variant="outline">Save</UiButton>
        </form>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.an-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.an-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr); gap: 8px 16px; align-items: center; padding: 10px 0; border-top: 1px solid var(--line); }
.an-app { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.an-unnamed { color: var(--bad); }
.an-meta { font-size: 12.5px; color: var(--text-muted); }
.an-id { font-size: 12px; overflow-wrap: anywhere; width: fit-content; max-width: 100%; }
.an-form { display: flex; gap: 8px; }
@media (max-width: 859.98px) { .an-row { grid-template-columns: minmax(0, 1fr); } }
</style>
