<script setup lang="ts">
type App = { id: string; platform: string; name: string | null; manual: string | null; minutes30d: number }

// Name apps by hand: a hand-set name wins over the App Store's. Unnamed apps come first.
const { data, refresh } = await useFetch<{ apps: App[] }>('/api/settings/app-names')
const drafts = ref<Record<string, string>>({})
watch(data, (d) => {
  drafts.value = Object.fromEntries((d?.apps ?? []).map(a => [a.id, a.manual ?? '']))
}, { immediate: true })
const PLATFORMS: Record<string, string> = { ios: 'iPhone', macos: 'Mac', androidtv: 'TV' }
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
  <section id="app-names">
    <h2>App names</h2>
    <p class="muted">
      Apps used in the last 30 days. iPhone apps are named from the App Store (the US store, then the Kenyan one); give any
      app a name of your own here and it wins everywhere. Leave the field empty and save to go back to the store's name.
    </p>
    <p v-if="!data?.apps.length" class="muted">No apps seen in the last 30 days.</p>
    <div v-else class="scroll">
      <table>
        <tbody>
          <tr><th>App</th><th>Device</th><th>Last 30 days</th><th>Your name</th><th /></tr>
          <tr v-for="a in data.apps" :key="a.id">
            <td>
              <b v-if="shown(a)">{{ shown(a) }}</b><span v-else class="unnamed">Unnamed</span>
              <div class="an-id"><code>{{ a.id }}</code></div>
            </td>
            <td>{{ PLATFORMS[a.platform] ?? a.platform }}</td>
            <td>{{ fmtMinutes(a.minutes30d) }}</td>
            <td>
              <input v-model="drafts[a.id]" :aria-label="`Name for ${a.id}`" maxlength="80" :placeholder="a.name ?? 'Name this app'" autocomplete="off" @keydown.enter.prevent="save(a)">
            </td>
            <td><button type="button" @click="save(a)">Save</button></td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.unnamed { color: var(--bad); }
.an-id { font-size: 12px; color: var(--text-muted); overflow-wrap: anywhere; }
</style>
