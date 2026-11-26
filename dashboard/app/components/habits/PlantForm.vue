<script setup lang="ts">
import { Trash2 } from 'lucide-vue-next'
import type { PlantRow } from '~~/shared/types/habits'

// Add a plant, or rename one, change its days or delete it (behind a confirm).
const props = defineProps<{ plant: PlantRow | null }>()
const open = defineModel<boolean>('open', { required: true })
const { change, saving } = useHabits()
const name = ref('')
const days = ref<number | null>(null)
const asking = ref(false)
watch(open, (v) => { if (v) { name.value = props.plant?.name ?? ''; days.value = props.plant?.everyDays ?? 3 } }, { immediate: true })
const valid = computed(() => name.value.trim().length > 0 && name.value.trim().length <= 60 && Number.isInteger(days.value) && days.value! >= 1 && days.value! <= 365)

async function save() {
  if (!valid.value) return
  const body = { name: name.value.trim(), everyDays: days.value }
  const ok = props.plant
    ? await change('PATCH', `/api/plants/${props.plant.id}`, body, `Saved ${body.name}`)
    : await change('POST', '/api/plants', { clientId: crypto.randomUUID(), ...body }, `Added ${body.name}`)
  if (ok) open.value = false
}
async function remove() {
  asking.value = false
  if (props.plant && await change('DELETE', `/api/plants/${props.plant.id}`, undefined, `Deleted ${props.plant.name}`)) open.value = false
}
</script>

<template>
  <UiDialog v-model:open="open">
    <UiDialogContent class="sm:max-w-[420px]">
      <UiDialogHeader>
        <UiDialogTitle>{{ plant ? 'Edit plant' : 'Add plant' }}</UiDialogTitle>
      </UiDialogHeader>
      <form class="pf" @submit.prevent="save">
        <label class="pf-field"><span>Name</span><UiInput v-model="name" maxlength="60" required /></label>
        <label class="pf-field"><span>Water every</span>
          <span class="pf-inline"><UiInput v-model.number="days" type="number" min="1" max="365" class="w-24" required /><span class="muted">days</span></span>
        </label>
        <p v-if="!plant" class="pf-note">It's due today, then every {{ days ?? 'few' }} {{ days === 1 ? 'day' : 'days' }} after you water it.</p>
        <UiDialogFooter class="pf-foot">
          <UiButton v-if="plant" type="button" variant="ghost" class="pf-del" @click="asking = true"><Trash2 aria-hidden="true" />Delete</UiButton>
          <UiButton type="button" variant="ghost" @click="open = false">Cancel</UiButton>
          <UiButton type="submit" :disabled="!valid || saving">{{ plant ? 'Save' : 'Add' }}</UiButton>
        </UiDialogFooter>
      </form>
    </UiDialogContent>
  </UiDialog>
  <HabitsConfirmDelete :open="asking" :title="`Delete ${plant?.name ?? 'this plant'}?`" text="It leaves the list. Its waterings stay on the dashboard." @confirm="remove" @cancel="asking = false" />
</template>

<style scoped>
.pf { display: flex; flex-direction: column; gap: 14px; }
.pf-field { display: flex; flex-direction: column; gap: 6px; font-size: 13px; font-weight: 500; }
.pf-inline { display: flex; align-items: center; gap: 10px; font-weight: 400; }
.pf-note { margin: 0; font-size: 12.5px; color: var(--text-muted); }
.pf-foot { gap: 8px; }
.pf-del { color: var(--bad); margin-right: auto; }
</style>
