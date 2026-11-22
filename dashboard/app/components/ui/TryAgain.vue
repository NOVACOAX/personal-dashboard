<script setup lang="ts">
import { LoaderCircle, RotateCw } from 'lucide-vue-next'
import { SOURCES, type SourceId } from '~~/shared/sources'
import { tryAgainMessage, worstAnswer, type RunAnswer, type TryAnswer } from '~/utils/tryAgain'

// "Try again now": runs the source's jobs one after another, then one toast says how it went (spec, Phase 4).
const props = withDefaults(defineProps<{ source: SourceId; jobs?: readonly string[]; label?: string; done?: string }>(), { label: 'Try again now' })
const emit = defineEmits<{ done: [] }>()
const busy = ref(false)

async function run() {
  if (busy.value) return
  busy.value = true
  const answers: TryAnswer[] = []
  for (const job of props.jobs ?? SOURCES[props.source].jobs) {
    try {
      answers.push(await $fetch<RunAnswer>(`/api/jobs/${job}/run`, { method: 'POST' }))
    } catch (e) {
      // 409: already running. Anything else: the request itself failed.
      const data = (e as { data?: { running?: boolean } } | null)?.data
      answers.push(data?.running ? { running: true } : new Error(errorText(e)))
    }
  }
  busy.value = false
  if (answers.length) {
    const m = tryAgainMessage(SOURCES[props.source].label, worstAnswer(answers), { done: props.done })
    notify(m.kind, m.text)
  }
  emit('done')
}
</script>

<template>
  <UiButton type="button" variant="outline" size="sm" :disabled="busy" :aria-busy="busy" @click="run">
    <LoaderCircle v-if="busy" class="animate-spin" aria-hidden="true" />
    <RotateCw v-else aria-hidden="true" />
    {{ busy ? 'Trying…' : label }}
  </UiButton>
</template>
