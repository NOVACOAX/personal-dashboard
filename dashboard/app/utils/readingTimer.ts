/** Seconds on the reading timer's clock: up to now while running, up to the pause while paused. */
export function timerElapsedSec(t: { startedAt: string; pausedAt: string | null }, now: number): number {
  const end = t.pausedAt ? Date.parse(t.pausedAt) : now
  return Math.max(0, Math.floor((end - Date.parse(t.startedAt)) / 1000))
}

/** 754 → "12:34", 3725 → "1:02:05" */
export function fmtTimerClock(sec: number): string {
  const h = Math.floor(sec / 3600)
  const mm = String(Math.floor((sec % 3600) / 60)).padStart(2, '0')
  const ss = String(sec % 60).padStart(2, '0')
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

/** A timer stopped without its page (the phone's Stop) asks for the page as soon as the banner shows it. */
export function asksForPage(t: { pausedAt: string | null; needsPage?: boolean } | null, asking: string | null): boolean {
  return !!t?.needsPage && !!t.pausedAt && asking === null
}
