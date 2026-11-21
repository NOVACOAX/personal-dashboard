import { pollPlan } from '~/utils/now'

/**
 * Runs `run` once a minute while the tab is visible and `enabled()` holds (e.g. Today showing today), and
 * once on coming back after a minute or more. Nothing while hidden. The page's first load counts as a run.
 */
export function useMinuteRefresh(run: () => unknown, enabled: () => boolean, everyMs = 60_000) {
  let last = Date.now()
  let timer: ReturnType<typeof setInterval> | undefined
  const check = () => {
    if (!enabled()) return
    if (pollPlan(document.visibilityState === 'visible', last, Date.now(), everyMs) !== 'fetch') return
    last = Date.now()
    void run()
  }
  onMounted(() => {
    timer = setInterval(check, 10_000)
    document.addEventListener('visibilitychange', check)
  })
  onBeforeUnmount(() => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', check)
  })
}
