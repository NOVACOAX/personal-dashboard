<script setup lang="ts">
type Entry = { label: string; bundleIds: string; domains: string }
type Saved = { list: { label: string; bundleIds: string[]; domains: string[] }[]; limitMin: number }
const emit = defineEmits<{ message: [text: string] }>()
const errorOf = (e: unknown) => (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? String(e)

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
    emit('message', 'Doom-scrolling list saved')
  } catch (e) { emit('message', errorOf(e)) }
}
</script>

<template>
  <section id="doom">
    <h2>Doom-scrolling</h2>
    <p class="muted">
      The apps and sites that count as doom-scrolling on Today. An iPhone app is matched by its bundle id and a site by its domain
      (subdomains count too), so Instagram on the phone and instagram.com in Chrome add up under one name.
    </p>
    <form @submit.prevent="save">
      <div class="scroll">
        <table>
          <tr><th>Name</th><th>iPhone app bundle ids</th><th>Website domains</th><th /></tr>
          <tr v-for="(e, i) in entries" :key="i">
            <td><input v-model="e.label" :aria-label="`Name, entry ${i + 1}`" maxlength="40" required></td>
            <td><input v-model="e.bundleIds" :aria-label="`Bundle ids for ${e.label || `entry ${i + 1}`}`" placeholder="com.example.app" autocomplete="off" spellcheck="false"></td>
            <td><input v-model="e.domains" :aria-label="`Domains for ${e.label || `entry ${i + 1}`}`" placeholder="example.com" autocomplete="off" spellcheck="false"></td>
            <td><button type="button" class="link" @click="remove(i)">Remove</button></td>
          </tr>
        </table>
      </div>
      <p class="muted">Separate several ids or domains with commas. Domains are plain names such as <code>x.com</code>, without https:// or a path.</p>
      <div class="row">
        <button type="button" class="ghost" :disabled="entries.length >= 30" @click="add">Add an app or site</button>
        <label>Daily limit (minutes) <input v-model.number="limitMin" type="number" min="5" max="600" step="1" required style="width: 90px"></label>
        <button type="submit">Save</button>
      </div>
    </form>
  </section>
</template>
