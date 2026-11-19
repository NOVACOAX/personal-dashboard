// The one reading timer, shared by the Reading pages and Today's card. State lives on the server
// (setting `reading.timer`), so a timer started on the phone shows here too.
export type RunningTimer = { bookId: number; title: string; startedAt: string; startPage: number }

const errorOf = (e: unknown) => (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? String(e)

export function useReadingTimer() {
  const timer = useState<RunningTimer | null>('reading-timer', () => null)
  const loaded = useState<boolean>('reading-timer-loaded', () => false)
  const error = ref('')
  async function refresh() {
    try {
      timer.value = await $fetch<RunningTimer | null>('/api/reading/timer')
      loaded.value = true
    } catch (e) { error.value = errorOf(e) }
  }
  async function start(bookId: number, startPage?: number): Promise<boolean> {
    error.value = ''
    try {
      timer.value = await $fetch<RunningTimer>('/api/reading/timer', { method: 'POST', body: { bookId, ...(startPage === undefined ? {} : { startPage }) } })
      return true
    } catch (e) { error.value = errorOf(e); return false }
  }
  async function stop(endPage: number): Promise<boolean> {
    error.value = ''
    try {
      await $fetch('/api/reading/timer/stop', { method: 'POST', body: { endPage } })
      timer.value = null
      return true
    } catch (e) { error.value = errorOf(e); return false }
  }
  return { timer, loaded, error, refresh, start, stop }
}
