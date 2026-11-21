import type { NowView } from '~~/shared/types/now'
import { pollPlan } from '~/utils/now'

const CHECK_MS = 10_000

/**
 * What's playing, from `/api/now`: on mount, then each minute while the tab is visible, and once when it's
 * shown again after a minute or more. Nothing is fetched while hidden. `clock` ticks each second only while
 * something with a length is playing, so progress bars move. A failed fetch keeps the last answer (no toast:
 * this is background) and tries again next minute.
 */
export function useNow() {
  const now = ref<NowView | null>(null)
  const clock = ref(Date.now())
  let last: number | null = null
  let busy = false
  let poll: ReturnType<typeof setInterval> | undefined
  let tick: ReturnType<typeof setInterval> | undefined

  async function load() {
    if (busy) return
    busy = true
    last = Date.now()
    try {
      now.value = await $fetch<NowView>('/api/now')
      clock.value = Date.now()
    } catch {
      // keep the last answer; the next check tries again
    } finally {
      busy = false
    }
  }
  const check = () => {
    if (pollPlan(document.visibilityState === 'visible', last, Date.now()) === 'fetch') void load()
  }

  const moving = computed(() => [...(now.value?.music ?? []), ...(now.value?.watching ?? [])]
    .some(i => i.isPlaying && i.durationMs !== null))
  watch(moving, (on) => {
    clearInterval(tick)
    tick = on ? setInterval(() => { clock.value = Date.now() }, 1000) : undefined
  })

  onMounted(() => {
    check()
    poll = setInterval(check, CHECK_MS)
    document.addEventListener('visibilitychange', check)
  })
  onBeforeUnmount(() => {
    clearInterval(poll)
    clearInterval(tick)
    document.removeEventListener('visibilitychange', check)
  })
  return { now, clock }
}
