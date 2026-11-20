<script setup lang="ts">
// "Name this place" for a spot with no saved place. The box starts with the nearest named point of interest from
// the map file (a guess; the user's own name wins), and Save creates the place, which then names every stay within 150 m.
const props = defineProps<{ lat: number; lon: number }>()
const emit = defineEmits<{ saved: [name: string] }>()

type Poi = { name: string; kind: string; distanceM: number }
const name = ref('')
const touched = ref(false)
const saving = ref(false)
const error = ref('')
const id = useId()

const { data: pois } = useFetch<Poi[]>('/api/places/nearby-pois', { server: false, lazy: true, query: { lat: props.lat, lon: props.lon } })
watch(pois, (list) => { if (!touched.value && list?.[0]) name.value = list[0].name }, { immediate: true })
const suggestion = computed(() => pois.value?.[0] ?? null)

async function save() {
  const n = name.value.trim()
  if (!n) { error.value = 'Type a name first.'; return }
  saving.value = true
  error.value = ''
  try {
    await $fetch('/api/places', { method: 'POST', body: { name: n, lat: props.lat, lon: props.lon } })
    notify('ok', `Saved “${n}”`)
    emit('saved', n)
  } catch {
    notify('error', 'Couldn\'t save the name. Try again.')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <form class="namebox" @submit.prevent="save">
    <label :for="id">Name this place</label>
    <div class="row">
      <input :id="id" v-model="name" type="text" maxlength="80" autocomplete="off" :placeholder="suggestion ? suggestion.name : 'e.g. Barber, Gym'" @input="touched = true">
      <button type="submit" class="btn" :disabled="saving">{{ saving ? 'Saving…' : 'Save' }}</button>
    </div>
    <p v-if="error" class="m-0 text-[13px] text-destructive" role="alert">{{ error }}</p>
    <p v-else-if="suggestion && !touched" class="hint">Suggested from the map: {{ Math.round(suggestion.distanceM) }} m away</p>
  </form>
</template>

<style scoped>
.namebox { display: flex; flex-direction: column; gap: 4px; margin-top: 6px; }
label { font-size: 12px; color: var(--text-muted); }
.row { display: flex; gap: 6px; }
input { flex: 1; min-width: 0; font: inherit; color: var(--text); background: var(--panel2); border: 1px solid var(--line); border-radius: 7px; padding: 6px 10px; min-height: 36px; }
.hint { margin: 0; color: var(--text-muted); font-size: 11.5px; }
@media (max-width: 859.98px) { input, .btn { min-height: 44px; } }
</style>
