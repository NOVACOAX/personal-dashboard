import type { HabitCard, HabitLogBody, HabitsToday, HabitUndoBody } from '~~/shared/types/habits'

// The web's taps on habits. The dashboard keeps the score: a tap posts with a fresh client id, then the page shows
// the dashboard's new answer (never a local +1), so taps from the phone at the same time are counted too.

export type TapKind = 'glass' | 'waterAll' | 'tick' | 'watered'
export type QuickAction = { kind: Exclude<TapKind, 'watered'> | null; label: string; undoable: boolean }

/** A habit card's one-tap action: water a glass (undoable), plants Water all, own habits a tick (undoable). */
export function quickAction(card: HabitCard): QuickAction {
  if (card.kind === 'water') return { kind: 'glass', label: '1 glass', undoable: true }
  if (card.kind === 'plants') return { kind: 'waterAll', label: 'Water all', undoable: false }
  if (card.kind === 'custom') return { kind: 'tick', label: 'Done', undoable: true }
  return { kind: null, label: '', undoable: false }
}

const stamp = () => ({ clientId: crypto.randomUUID(), at: new Date().toISOString(), utcOffsetMin: -new Date().getTimezoneOffset() })

/** The log for a tap. Water leaves the amount to the dashboard (its glass size); Water all names no plants. */
export function logBody(card: HabitCard, kind: TapKind, plantId?: number): HabitLogBody {
  switch (kind) {
    case 'glass': return { ...stamp(), habitKey: 'water' }
    case 'waterAll': return { ...stamp(), habitKey: 'plants' }
    case 'watered': return { ...stamp(), habitKey: 'plants', plantIds: plantId === undefined ? [] : [plantId] }
    case 'tick': return { ...stamp(), habitId: card.id }
  }
}

/** Undo takes off the newest of today's not-undone logs, wherever it was made; null when there is none. */
export const undoTarget = (card: HabitCard): string | null => card.todayLogIds.at(-1) ?? null

export function undoBody(card: HabitCard): HabitUndoBody | null {
  const target = undoTarget(card)
  return target === null ? null : { clientId: crypto.randomUUID(), target }
}

/** Post a tap, then fetch the dashboard's answer (also after a failed post, so the page is never left stale). */
export async function tapAndRefresh<T = HabitsToday>(
  post: (path: string, body: unknown) => Promise<unknown>,
  get: () => Promise<T>,
  path: string, body: unknown,
): Promise<T> {
  try {
    await post(path, body)
  } catch (e) {
    await get().catch(() => null)
    throw e
  }
  return get()
}

/**
 * Orders answers to requests for the same data: each request takes a number when it starts, and its answer is used
 * only if no request that started later has been answered already. A slow refresh can't overwrite a tap's answer.
 */
export function newestWins(state: { started: number; applied: number } = { started: 0, applied: 0 }) {
  return {
    begin: (): number => ++state.started,
    accept(n: number): boolean {
      if (n < state.applied) return false
      state.applied = n
      return true
    },
  }
}
