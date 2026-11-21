import { fromLocal, HOME_TZ } from '../../lib/dates'

/** One app in front on the TV. `open`: still in front at `until` (read again next run). */
export type TvSpan = { pkg: string; start: Date; end: Date; open: boolean }

type Ev = { at: Date; type: string; pkg: string; cls: string | null }

const OPENS = new Set(['ACTIVITY_RESUMED', 'MOVE_TO_FOREGROUND'])
const PAUSES = new Set(['ACTIVITY_PAUSED', 'MOVE_TO_BACKGROUND'])
/** Launchers and system UI: time on them isn't an app. The TV's own home app is passed in (`opts.home`). */
const LAUNCHERS = new Set(['com.google.android.tvlauncher', 'com.google.android.apps.tv.launcherx', 'com.android.systemui'])
/** A pause and a resume of the same app this close together (switching activities) is one span. */
const MERGE_MS = 2_000
const LINE = /^\s+time="([^"]+)" type=(\S+) package=(\S+)(?: class=(\S+))?/

/** The "Last 24 hour events" lines of `dumpsys usagestats`, in the TV's time zone. */
function events(dump: string, tz: string): Ev[] {
  const out: Ev[] = []
  let inEvents = false
  for (const line of dump.split('\n')) {
    if (/^\s+Last 24 hour events/.test(line)) { inEvents = true; continue }
    if (!inEvents) continue
    const m = LINE.exec(line)
    if (!m) {
      if (line.trim() && !/^\s{4}/.test(line)) break // the next section
      continue
    }
    try {
      out.push({ at: fromLocal(m[1]!, tz), type: m[2]!, pkg: m[3]!, cls: m[4] ?? null })
    } catch {
      // an unreadable time: skip the line
    }
  }
  return out
}

/**
 * Foreground spans from `dumpsys usagestats`: a resume opens an app; a pause, the screen going off or a
 * shutdown closes it. A shutdown is logged when the TV boots again (after a power cut), so a span it closes
 * ends at the last event seen before it, not hours later. Spans that ended by `since` are left out.
 */
export function foregroundSpans(dump: string, since: Date, until: Date, opts: { home?: string | null; tz?: string } = {}): TvSpan[] {
  const out: TvSpan[] = []
  const excluded = (e: Ev) => LAUNCHERS.has(e.pkg) || e.pkg === opts.home || /\.FallbackHome$/.test(e.cls ?? '')
  let cur: { pkg: string; start: Date; pausedAt: Date | null } | null = null
  let lastAt: Date | null = null
  const close = (end: Date) => {
    if (cur && end > cur.start) out.push({ pkg: cur.pkg, start: cur.start, end, open: false })
    cur = null
  }
  for (const e of events(dump, opts.tz ?? HOME_TZ)) {
    if (e.at > until) break
    if (OPENS.has(e.type)) {
      if (excluded(e)) close(cur?.pausedAt ?? e.at)
      else if (cur && cur.pkg === e.pkg && (!cur.pausedAt || e.at.getTime() - cur.pausedAt.getTime() <= MERGE_MS)) cur.pausedAt = null
      else {
        close(cur?.pausedAt ?? e.at)
        cur = { pkg: e.pkg, start: e.at, pausedAt: null }
      }
    } else if (PAUSES.has(e.type)) {
      if (cur && cur.pkg === e.pkg && !cur.pausedAt) cur.pausedAt = e.at
    } else if (e.type === 'SCREEN_NON_INTERACTIVE') {
      close(cur?.pausedAt ?? e.at)
    } else if (e.type === 'DEVICE_SHUTDOWN' || e.type === 'DEVICE_STARTUP') {
      close(cur?.pausedAt ?? lastAt ?? e.at)
    }
    lastAt = e.at
  }
  if (cur) {
    const c = cur as { pkg: string; start: Date; pausedAt: Date | null }
    if (c.pausedAt) close(c.pausedAt)
    else if (until > c.start) out.push({ pkg: c.pkg, start: c.start, end: until, open: true })
  }
  return out.filter(s => s.end > since)
}
