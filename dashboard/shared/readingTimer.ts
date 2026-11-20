// The reading timer's pause rule, shared by the server (which applies it) and the page (which asks for the page
// reached before resuming): a pause longer than this ends the session, and resuming starts a new one.
export const PAUSE_ENDS_SESSION_MS = 10 * 60_000

/** Would resuming at `now` after pausing at `pausedAt` start a new session? Exactly 10 minutes still continues. */
export function resumeStartsNewSession(pausedAt: string, now: Date | number): boolean {
  return (typeof now === 'number' ? now : now.getTime()) - Date.parse(pausedAt) > PAUSE_ENDS_SESSION_MS
}
