<script setup lang="ts">
// The running reading timer: book, start time and page, a live clock, and "Stop and log pages" asking for the end page inline.
const emit = defineEmits<{ stopped: [] }>()
const { timer, stop } = useReadingTimer()
const now = ref(Date.now())
let tick: ReturnType<typeof setInterval> | undefined
onMounted(() => { tick = setInterval(() => { now.value = Date.now() }, 1000) })
onBeforeUnmount(() => clearInterval(tick))

const clock = computed(() => {
  if (!timer.value) return ''
  const s = Math.max(0, Math.floor((now.value - Date.parse(timer.value.startedAt)) / 1000))
  const h = Math.floor(s / 3600)
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
})
const asking = ref(false)
const endPage = ref<number | null>(null)
watch(asking, (v) => { if (v && timer.value) endPage.value = timer.value.startPage })
async function save() {
  if (endPage.value === null) return
  if (await stop(endPage.value)) {
    asking.value = false
    emit('stopped')
  }
}
</script>

<template>
  <section v-if="timer" class="timer" aria-label="Reading timer" aria-live="polite">
    <div class="who">
      <span class="lbl">Reading now · physical · started {{ fmtClock(timer.startedAt) }}</span>
      <b>{{ timer.title }}</b> <span class="muted">from page {{ timer.startPage }}</span>
    </div>
    <span class="clock" role="timer">{{ clock }}</span>
    <form v-if="asking" class="ask" @submit.prevent="save">
      <label>Page you reached <UiInput v-model.number="endPage" type="number" inputmode="numeric" :min="timer.startPage" required style="width: 90px" /></label>
      <UiButton type="submit" class="primary">Save</UiButton>
      <UiButton type="button" variant="outline" @click="asking = false">Cancel</UiButton>
    </form>
    <UiButton v-else type="button" class="primary" @click="asking = true">Stop and log pages</UiButton>
  </section>
</template>

<style scoped>
.timer { display: flex; gap: 16px; align-items: center; flex-wrap: wrap; background: var(--panel); border: 1px solid var(--c-read); border-radius: 10px; padding: 12px 16px; }
.who { display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 200px; }
.lbl { color: var(--text-muted); font-size: 12px; }
.muted { color: var(--text-muted); }
.clock { font-size: 26px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--c-read); }
.ask { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.ask label { display: flex; gap: 6px; align-items: center; font-size: 13px; }
.primary { background: var(--c-read); color: #fff; border-color: var(--c-read); }
</style>
