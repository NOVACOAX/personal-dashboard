// The one reading timer, shared by the Reading pages and Today's card. State lives on the server
// (setting `reading.timer`), so a timer started on the phone shows here too.
/** `pausedAt` is set while the clock is stopped (paused, or stopped and waiting for the page reached). */
export type RunningTimer = { bookId: number; title: string; startedAt: string; startPage: number; pausedAt: string | null; needsPage?: boolean; pages?: number | null }


export function useReadingTimer() {
  const timer = useState<RunningTimer | null>('reading-timer', () => null)
  const loaded = useState<boolean>('reading-timer-loaded', () => false)
  const error = ref('')
  async function refresh() {
    try {
      timer.value = await $fetch<RunningTimer | null>('/api/reading/timer')
      loaded.value = true
    } catch (e) { error.value = errorText(e) }
  }
  async function start(bookId: number, startPage?: number): Promise<boolean> {
    error.value = ''
    try {
      timer.value = await $fetch<RunningTimer>('/api/reading/timer', { method: 'POST', body: { bookId, ...(startPage === undefined ? {} : { startPage }) } })
      return true
    } catch (e) { notify('error', errorText(e)); return false }
  }
  async function stop(endPage: number): Promise<boolean> {
    error.value = ''
    try {
      await $fetch('/api/reading/timer/stop', { method: 'POST', body: { endPage } })
      timer.value = null
      return true
    } catch (e) { notify('error', errorText(e)); return false }
  }
  /** Stops the clock (the session goes on if resumed within 10 minutes). */
  async function pause(): Promise<boolean> {
    try {
      timer.value = await $fetch<RunningTimer>('/api/reading/timer/pause', { method: 'POST' })
      return true
    } catch (e) { notify('error', errorText(e)); return false }
  }
  /** Starts the clock again; after more than 10 minutes paused, `endPage` closes the old session and a new one starts. */
  async function resume(endPage?: number): Promise<boolean> {
    try {
      timer.value = await $fetch<RunningTimer>('/api/reading/timer/resume', { method: 'POST', body: endPage === undefined ? {} : { endPage } })
      return true
    } catch (e) { notify('error', errorText(e)); return false }
  }
  return { timer, loaded, error, refresh, start, stop, pause, resume }
}
