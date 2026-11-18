// Website-time tracking logic, free of browser APIs so it can be tested with `node --test`.
// Time counts only while a website is the active tab, the browser window has focus and the user
// isn't idle or locked. Only the domain is kept, never the full address.

const MIN_VISIT_MS = 5000
const MAX_SILENCE_MS = 150_000 // the background alarm fires every minute

/** "https://www.youtube.com/watch?v=…" → "youtube.com"; anything that isn't an http(s) page → null. */
export function domainOf(url) {
  if (typeof url !== 'string') return null
  let u
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
  return u.hostname.replace(/^www\./, '') || null
}

/**
 * `state` restores a `snapshot()`: Chrome stops an extension's background worker after ~30 s of
 * quiet, so the worker saves the tracker after every change and revives it on wake.
 */
export function createTracker({ minVisitMs = MIN_VISIT_MS, maxSilenceMs = MAX_SILENCE_MS, state } = {}) {
  let domain = state?.domain ?? null
  let focused = state?.focused ?? true
  let idle = state?.idle ?? 'active'
  let visitStart = state?.visitStart ?? null // ms; set while counting
  let lastSeen = state?.lastSeen ?? null // ms; last event or alarm tick
  let closed = state?.closed ? [...state.closed] : []

  const counting = () => domain !== null && focused && idle === 'active'

  function close(at) {
    if (visitStart !== null && at - visitStart >= minVisitMs) closed.push({ domain, start: visitStart, end: at })
    visitStart = null
  }

  /**
   * The browser checks in at least once a minute (an alarm). A longer silence means the laptop slept
   * or the browser was closed, so the open visit ended when we last heard anything.
   */
  function tick(at) {
    if (lastSeen !== null && at - lastSeen > maxSilenceMs && visitStart !== null) {
      close(lastSeen)
      if (counting()) visitStart = at
    }
    lastSeen = at
  }

  /** Apply a change at time `at`: close the running visit if it ends, open one if counting starts. */
  function change(at, apply) {
    tick(at)
    const before = counting() ? domain : null
    apply()
    const after = counting() ? domain : null
    if (before === after) return
    if (before !== null) {
      const d = domain
      domain = before
      close(at)
      domain = d
    }
    if (after !== null) visitStart = at
  }

  return {
    onActive(newDomain, at) { change(at, () => { domain = newDomain }) },
    onFocus(isFocused, at) { change(at, () => { focused = isFocused }) },
    onIdle(newState, at) { change(at, () => { idle = newState }) },
    /** Plain, JSON-safe state for chrome.storage.local. */
    snapshot() { return { domain, focused, idle, visitStart, lastSeen, closed: [...closed] } },
    /** Finished visits so far. A long visit is cut at `at` and continues, so nothing waits forever. */
    drain(at) {
      tick(at)
      if (counting() && visitStart !== null && at - visitStart >= minVisitMs) {
        closed.push({ domain, start: visitStart, end: at })
        visitStart = at
      }
      const out = closed
      closed = []
      return out
    },
  }
}
