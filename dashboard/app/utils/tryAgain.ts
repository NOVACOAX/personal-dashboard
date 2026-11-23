// The toast after "Try again now": what the job's run came to, in the diagnosis' words.
import { explainError, NOT_CONNECTED } from './diagnose'
import { fmtClock } from './format'

export type RunAnswer = { ok: boolean; skipped?: true; error?: string; stats?: Record<string, unknown> }

export function tryAgainMessage(label: string, result: TryAnswer, opts: { done?: string } = {}): { kind: 'ok' | 'error'; text: string } {
  if (result instanceof Error) return { kind: 'error', text: `${label}: could not start the sync (${result.message})` }
  if ('running' in result) return { kind: 'ok', text: 'Already running; it will finish on its own' }
  if (!result.ok) return { kind: 'error', text: `${label} failed again: ${explainError(label, '/settings', result.error ?? '', 0, null).title}` }
  const skipped = result.stats?.skipped
  if (typeof skipped === 'string' && NOT_CONNECTED.has(skipped)) return { kind: 'ok', text: `${label}: nothing to sync (not connected)` }
  if (skipped === 'no-snapshot') return { kind: 'ok', text: `${label}: nothing to import (no snapshot on the server)` }
  if (skipped === 'rate-limited') {
    const until = typeof result.stats?.until === 'string' ? ` until ${fmtClock(result.stats.until)}` : ''
    return { kind: 'ok', text: `${label}: lookups paused${until}, ${label} asked the dashboard to slow down` }
  }
  return { kind: 'ok', text: `${label} ${opts.done ?? 'synced'}` }
}

export type TryAnswer = RunAnswer | { running: true } | Error

function rank(a: TryAnswer): number {
  if (a instanceof Error) return 3
  if ('running' in a) return 2
  if (!a.ok) return 4
  const skipped = a.stats?.skipped
  return typeof skipped === 'string' && NOT_CONNECTED.has(skipped) ? 1 : 0
}

/** The answer a source's toast is about when it has several jobs: the most serious one (the first on a tie). */
export function worstAnswer(answers: TryAnswer[]): TryAnswer {
  return answers.reduce((worst, a) => (rank(a) > rank(worst) ? a : worst))
}
