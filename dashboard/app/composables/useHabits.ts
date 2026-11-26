import type { HabitCard, HabitsToday } from '~~/shared/types/habits'

/**
 * Today's habits, shared by the Habits page and the Today card. A tap posts with a fresh client id and then shows
 * the dashboard's new answer, so a glass tapped on the phone at the same time is counted too. While a habit's
 * request is in flight its id is in `busy`, and its buttons are disabled: a double click can't log twice.
 */
export function useHabits() {
  const today = useState<HabitsToday | null>('habits-today', () => null)
  const failed = useState<boolean>('habits-today-failed', () => false)
  const busy = useState<Set<number>>('habits-busy', () => new Set())
  /** Bumped after every tap and change, so the calendars refetch their history. */
  const changes = useState<number>('habits-changes', () => 0)

  // Every fetch of today's answer is numbered: a slow one never overwrites a newer one (a tap's refetch).
  const order = newestWins(useState('habits-order', () => ({ started: 0, applied: 0 })).value)
  async function get(): Promise<HabitsToday | null> {
    const n = order.begin()
    const v = await $fetch<HabitsToday>('/api/habits/today')
    return order.accept(n) ? v : null
  }
  async function refresh(): Promise<void> {
    try {
      const v = await get()
      if (v) today.value = v
      failed.value = false
    } catch {
      failed.value = !today.value
    }
  }

  async function run(card: HabitCard, path: string, body: unknown): Promise<boolean> {
    if (busy.value.has(card.id)) return false
    busy.value = new Set([...busy.value, card.id])
    try {
      const v = await tapAndRefresh((p, b) => $fetch(p, { method: 'POST', body: b as Record<string, unknown> }), get, path, body)
      if (v) today.value = v
      changes.value++
      return true
    } catch (e) {
      notify('error', errorText(e))
      return false
    } finally {
      const next = new Set(busy.value)
      next.delete(card.id)
      busy.value = next
    }
  }

  const tap = (card: HabitCard, kind: TapKind, plantId?: number) => run(card, '/api/habits/logs', logBody(card, kind, plantId))
  async function undo(card: HabitCard): Promise<boolean> {
    const body = undoBody(card)
    return body ? run(card, '/api/habits/logs/undo', body) : false
  }

  /** A change that isn't a tap (goals, own habits, plants): send it, then refresh. True when it went through. */
  const saving = ref(false)
  async function change(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body: Record<string, unknown> | undefined, done: string): Promise<boolean> {
    if (saving.value) return false
    saving.value = true
    try {
      await $fetch(path, { method, body })
      notify('ok', done)
      return true
    } catch (e) {
      notify('error', errorText(e))
      return false
    } finally {
      saving.value = false
      await refresh()
      changes.value++
    }
  }
  return { today, failed, busy, saving, changes, refresh, tap, undo, change }
}
