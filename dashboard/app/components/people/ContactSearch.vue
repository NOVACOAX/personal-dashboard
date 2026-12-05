<script setup lang="ts">
import type { ContactHit } from '~/utils/people'

// Search over contacts: for `add`, those not on the People page yet; for `link`, all of them, a contact already on a
// face's profile greyed ("On <name>'s profile"). Picking one emits it.
const props = withDefaults(defineProps<{ label: string; busy?: boolean; purpose?: 'add' | 'link' }>(), { purpose: 'add' })
const emit = defineEmits<{ pick: [hit: ContactHit] }>()
const q = ref('')
const hits = ref<ContactHit[]>([])
const failed = ref(false)
let run = 0
let timer: ReturnType<typeof setTimeout> | undefined
async function search() {
  const mine = ++run
  try {
    const r = await $fetch<{ contacts: ContactHit[] }>('/api/persons/contacts', { query: { q: q.value, for: props.purpose } })
    if (mine === run) { hits.value = r.contacts; failed.value = false }
  } catch { if (mine === run) failed.value = true }
}
watch(q, () => { clearTimeout(timer); timer = setTimeout(search, 200) })
onMounted(search)
const id = useId()
</script>

<template>
  <div class="cs">
    <UiLabel :for="id" class="sr-only">{{ label }}</UiLabel>
    <UiInput :id="id" v-model="q" type="search" :placeholder="label" autocomplete="off" />
    <p v-if="failed" class="m-0 text-[13px] text-destructive" role="alert">Couldn't search your contacts.</p>
    <ul v-else-if="hits.length" class="hits">
      <li v-for="h in hits" :key="h.resourceName">
        <button type="button" :disabled="busy || h.heldBy?.blocking" @click="emit('pick', h)">
          <strong>{{ h.name }}</strong>
          <span v-if="h.heldBy?.blocking">On {{ h.heldBy.name }}'s profile</span>
          <span v-else-if="h.heldBy">On People without a face: merges into this profile</span>
          <span v-else-if="h.detail">{{ h.detail }}</span>
        </button>
      </li>
    </ul>
    <p v-else class="m-0 text-[13px] text-muted-foreground">No contacts match.</p>
  </div>
</template>

<style scoped>
.cs { display: flex; flex-direction: column; gap: 8px; }
.hits { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; max-height: 280px; overflow-y: auto; }
.hits button { width: 100%; display: flex; gap: 10px; align-items: baseline; justify-content: space-between; text-align: left; padding: 8px 10px; border: 0; border-radius: 6px; background: none; font: inherit; color: inherit; cursor: pointer; min-height: 44px; }
.hits button:hover:not(:disabled) { background: var(--panel2); }
.hits button:disabled { cursor: default; opacity: 0.5; }
.hits button span { color: var(--text-muted); font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.hits button strong { font-weight: 500; flex: none; max-width: 60%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
