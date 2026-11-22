// What a failing job's stored error means, in words, and what to do about it (spec, Phase 4 "Source failing →
// diagnosis"). A pure function of `/api/jobs`' row: the same text gives the same diagnosis on every page.
import { SOURCES, type SourceId } from '~~/shared/sources'

export type JobStatus = {
  name: string
  cron: string
  source: SourceId | null
  /** Run by hand only (e.g. the Notion import). */
  manual?: boolean
  lastRun: { startedAt: string; finishedAt: string | null; ok: boolean | null; error: string | null; stats: Record<string, unknown> | null } | null
  lastOk: { finishedAt: string | null } | null
  /** When the current run of failures began; null while the latest run is fine. */
  failingSince: string | null
  /** While a run is in progress: the latest run that finished, so a failure doesn't vanish each time it runs again. */
  lastFinished?: JobStatus['lastRun']
}

export type Diagnosis = {
  tone: 'bad' | 'warn' | 'info'
  title: string
  action: string
  link?: { label: string; href: string }
  since: string | null
  /** false when running the job again can't help (not connected; a restart cut-off). */
  retry?: false
}

const MINUTE = 60_000
/** Skips that mean the source isn't connected; jobs say it several ways. */
export const NOT_CONNECTED: ReadonlySet<string> = new Set(['not-configured', 'not-connected', 'no-api-key', 'no-opengym-data', 'disconnected'])
const GOOGLE_CONSOLES = new Set(['console.developers.google.com', 'console.cloud.google.com'])

function failingFor(ms: number): string {
  const mins = Math.round(ms / MINUTE)
  if (mins < 60) return `failing for ${mins} min`
  const hours = Math.round(mins / 60)
  return hours < 48 ? `failing for ${hours} h` : `failing for ${Math.round(hours / 24)} days`
}

/** The first Google console URL in an error, or null. Any other host is never linked. */
function googleConsoleUrl(error: string): string | null {
  for (const m of error.matchAll(/https:\/\/[^\s"'<>]+/g)) {
    const raw = m[0].replace(/[.,;)]+$/, '')
    try {
      const u = new URL(raw)
      if (u.protocol === 'https:' && GOOGLE_CONSOLES.has(u.hostname)) return u.toString()
    } catch { /* not a URL */ }
  }
  return null
}

export function diagnose(job: JobStatus, now: number, opts: { inSettings?: boolean } = {}): Diagnosis | null {
  const run = job.lastRun?.ok === null ? (job.lastFinished ?? null) : job.lastRun
  if (!run || run.ok === null) return null
  if (job.manual && !opts.inSettings) return null
  const info = job.source ? SOURCES[job.source] : null
  const label = info?.label ?? job.name
  const settingsHref = `/settings#${info?.anchor ?? 'jobs'}`

  if (run.ok) {
    const skipped = run.stats?.skipped
    if (typeof skipped === 'string' && NOT_CONNECTED.has(skipped)) {
      return { tone: 'info', title: `${label}: not connected yet`, action: 'Connect it in Settings', link: { label: 'Connect in Settings', href: settingsHref }, since: null, retry: false }
    }
    if (skipped === 'token-rejected') return keyStopped(label, settingsHref, null)
    return null
  }

  const error = run.error ?? ''
  if (/^interrupted: server restarted/i.test(error)) {
    return opts.inSettings
      ? { tone: 'info', title: 'Cut off by a server restart', action: 'Nothing to do: it runs again on its schedule', since: null, retry: false }
      : null
  }

  const startedMs = Date.parse(job.failingSince ?? run.startedAt)
  const failingMs = Number.isNaN(startedMs) ? 0 : Math.max(0, now - startedMs)
  // A minute job's blip recovers by itself within a minute or two.
  if (job.cron === '* * * * *' && failingMs < 5 * MINUTE) return null
  const since = failingMs >= 10 * MINUTE ? failingFor(failingMs) : null

  return explainError(label, settingsHref, error, failingMs, since)
}

/** The diagnosis for a failed run's error text (also used by "Try again now"'s toast). */
export function explainError(label: string, settingsHref: string, error: string, failingMs: number, since: string | null): Diagnosis {
  // First: a database error can mention a timeout or an abort and is still the dashboard's own.
  if (/^(Failed query|database:)/.test(error)) {
    return { tone: 'bad', title: "The dashboard's database refused a write", action: 'This is a dashboard bug: tell Claude what the Jobs table says', since }
  }
  if (/fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EHOSTUNREACH|ECONNRESET|timeout|timed out|aborted/i.test(error)) {
    return { tone: failingMs < 60 * MINUTE ? 'info' : 'bad', title: `The server couldn't reach ${label}`, action: "Check it's running and on the network", since }
  }
  if (/:(not-connected|not-configured)\b/.test(error)) {
    return { tone: 'info', title: `${label}: not connected yet`, action: 'Connect it in Settings', link: { label: 'Connect in Settings', href: settingsHref }, since, retry: false }
  }
  const status = Number(/HTTP (\d{3})/.exec(error)?.[1] ?? NaN)
  if (status === 401 || /reconnect-needed/.test(error)) return keyStopped(label, settingsHref, since)
  if (status === 403 && /has not been used in project/.test(error)) {
    const api = /((?:Google )?[\w ]+? API) has not been used/.exec(error)?.[1]?.trim() ?? 'Google API'
    const href = googleConsoleUrl(error)
    return {
      tone: 'bad',
      title: `The ${api} is turned off for your Google project`,
      action: 'Enable it, then try again',
      ...(href ? { link: { label: `Enable the ${api}`, href } } : {}),
      since,
    }
  }
  if (status === 403) {
    const path = /\son (\/[\w/-]*)/.exec(error)?.[1]
    return { tone: 'bad', title: `${label} refused: the key lacks a permission`, action: `Check the key's permissions in ${label}${path ? ` (refused on ${path})` : ''}`, since }
  }
  if (status === 429) return { tone: 'warn', title: `${label} asked the dashboard to slow down`, action: 'Nothing to do: it tries again on its schedule', since }
  if (status >= 500 && status < 600) return { tone: 'bad', title: `${label} itself returned an error`, action: `Check ${label}'s logs`, since }
  const short = error.length > 120 ? `${error.slice(0, 120)}…` : error
  return { tone: 'bad', title: `${label} failed: ${short || 'no reason given'}`, action: 'Try again; if it keeps failing, check the Jobs table', since }
}

function keyStopped(label: string, href: string, since: string | null): Diagnosis {
  return { tone: 'bad', title: `The key or sign-in for ${label} stopped working`, action: 'Reconnect it in Settings', link: { label: 'Reconnect in Settings', href }, since }
}

