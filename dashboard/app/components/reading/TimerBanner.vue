<script setup lang="ts">
import { resumeStartsNewSession } from '~~/shared/readingTimer'
import { asksForPage, fmtTimerClock, timerElapsedSec } from '~/utils/readingTimer'

// The running reading timer: book, start time and page, a live clock, Pause/Resume and Stop.
// Stop stops the clock at once (the session ends then), then asks for the page reached; Cancel leaves it paused.
// Resuming more than 10 minutes after pausing saves the paused session (asking its page) and starts a new one.
const emit = defineEmits<{ saved: [] }>()
const { timer, stop, pause, resume } = useReadingTimer()
const now = ref(Date.now())
let tick: ReturnType<typeof setInterval> | undefined
onMounted(() => { tick = setInterval(() => { now.value = Date.now() }, 1000) })
onBeforeUnmount(() => clearInterval(tick))

const paused = computed(() => !!timer.value?.pausedAt)
const clock = computed(() => (timer.value ? fmtTimerClock(timerElapsedSec(timer.value, now.value)) : ''))

/** What the page box is for: ending the session (Stop), or closing it before a resume after a long pause. */
const asking = ref<'stop' | 'resume' | null>(null)
const endPage = ref<number | null>(null)
const busy = ref(false)
function ask(why: 'stop' | 'resume') {
  endPage.value = timer.value?.startPage ?? 0
  asking.value = why
}
// Stopped on the phone (or its widget) without a page: ask for it here.
watch(() => timer.value, (t) => { if (asksForPage(t, asking.value)) ask('stop') }, { immediate: true })

async function onStop() {
  busy.value = true
  if (paused.value || await pause()) ask('stop')
  busy.value = false
}
async function onResume() {
  const t = timer.value
  if (!t?.pausedAt) return
  if (resumeStartsNewSession(t.pausedAt, Date.now())) { ask('resume'); return }
  busy.value = true
  await resume()
  busy.value = false
}
async function onPause() {
  busy.value = true
  await pause()
  busy.value = false
}
async function save() {
  if (endPage.value === null) return
  busy.value = true
  const why = asking.value
  const ok = why === 'resume' ? await resume(endPage.value) : await stop(endPage.value)
  busy.value = false
  if (!ok) return
  asking.value = null
  notify('ok', why === 'resume' ? 'Session saved; a new one has started' : 'Session saved')
  emit('saved')
}
</script>

<template>
  <section v-if="timer" class="timer" :class="{ paused }" aria-label="Reading timer" aria-live="polite">
    <div class="who">
      <span class="lbl">
        Reading now · physical · started {{ fmtClock(timer.startedAt) }}<template v-if="timer.pausedAt"> · paused at {{ fmtClock(timer.pausedAt) }}</template>
      </span>
      <b>{{ timer.title }}</b> <span class="muted">from page {{ timer.startPage }}</span>
    </div>
    <span class="clock" role="timer">{{ clock }}<small v-if="paused"> paused</small></span>
    <form v-if="asking" class="ask" @submit.prevent="save">
      <p v-if="asking === 'resume'" class="why">Paused for more than 10 minutes, so this was one session and a new one starts now.</p>
      <label>Page you reached <UiInput v-model.number="endPage" type="number" inputmode="numeric" :min="timer.startPage" :max="timer.pages ?? undefined" required style="width: 90px" /></label>
      <UiButton type="submit" class="primary" :disabled="busy">{{ asking === 'resume' ? 'Save and resume' : 'Save' }}</UiButton>
      <UiButton type="button" variant="outline" :disabled="busy" @click="asking = null">Cancel</UiButton>
    </form>
    <div v-else class="acts">
      <UiButton v-if="paused" type="button" variant="outline" :disabled="busy" @click="onResume">Resume</UiButton>
      <UiButton v-else type="button" variant="outline" :disabled="busy" @click="onPause">Pause</UiButton>
      <UiButton type="button" class="primary" :disabled="busy" @click="onStop">Stop</UiButton>
    </div>
  </section>
</template>

<style scoped>
.timer { display: flex; gap: 16px; align-items: center; flex-wrap: wrap; background: var(--panel); border: 1px solid var(--c-read); border-radius: 10px; padding: 12px 16px; }
.timer.paused { border-style: dashed; }
.who { display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 200px; }
.lbl { color: var(--text-muted); font-size: 12px; }
.muted { color: var(--text-muted); }
.clock { font-size: 26px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--c-read); }
.paused .clock { color: var(--text-muted); }
.clock small { font-size: 13px; font-weight: 500; }
.acts { display: flex; gap: 8px; flex-wrap: wrap; }
.ask { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.ask .why { flex-basis: 100%; margin: 0; font-size: 13px; color: var(--text-muted); }
.ask label { display: flex; gap: 6px; align-items: center; font-size: 13px; }
.primary { background: var(--c-read); color: #fff; border-color: var(--c-read); }
@media (max-width: 859.98px) {
  .acts :deep(button), .ask :deep(button) { min-height: 44px; }
}
</style>
