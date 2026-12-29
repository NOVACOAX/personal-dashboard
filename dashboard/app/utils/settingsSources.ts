// What a source's card in Settings shows in its header: a status badge and when it last synced well.
import { SOURCES, type SourceId } from '~~/shared/sources'
import type { Diagnosis, JobStatus } from './diagnose'
import { diagnose } from './diagnose'
import { failingJobs, sourceDiagnosis } from './syncHealth'

export type BadgeTone = 'good' | 'bad' | 'warn' | 'muted'

/** The diagnosis a Settings card shows: as on pages, plus a restart cut-off (neutral) and manual jobs. */
export function cardDiagnosis(jobs: JobStatus[], source: SourceId, now: number): Diagnosis | null {
  return sourceDiagnosis(jobs, source, now, { inSettings: true })?.d ?? null
}

/** The jobs a card's "Try again now" runs: only the failing ones. */
export const cardJobs = (jobs: JobStatus[], source: SourceId): string[] => failingJobs(jobs, source)

/** One line of the Jobs table: what the job's last run came to. A failed run never reads "ok". */
export function jobResult(job: JobStatus, now: number): { tone: BadgeTone; title: string; action: string | null } {
  if (!job.lastRun) return { tone: 'muted', title: 'Never ran', action: null }
  if (job.lastRun.ok === null) return { tone: 'muted', title: 'Running…', action: null }
  const d = diagnose({ ...job, lastFinished: null }, now, { inSettings: true })
  if (d) return { tone: d.tone === 'info' ? 'muted' : d.tone, title: d.since ? `${d.title} · ${d.since}` : d.title, action: d.action }
  if (job.lastRun.ok === false) return { tone: 'muted', title: 'Failed; it tries again within a minute', action: null }
  return { tone: 'good', title: 'ok', action: null }
}

export function sourceBadge(s: { configured: boolean; oauthStatus?: string; diagnosis: Diagnosis | null }): { label: string; tone: BadgeTone } {
  if (s.oauthStatus === 'reconnect-needed' || s.diagnosis?.action === 'Reconnect it in Settings') return { label: 'Reconnect needed', tone: 'bad' }
  if (!s.configured) return { label: 'Not connected', tone: 'muted' }
  if (s.diagnosis && s.diagnosis.tone !== 'info') return { label: 'Failing', tone: s.diagnosis.tone }
  return { label: 'Connected', tone: 'good' }
}

function ago(ms: number): string {
  const mins = Math.max(0, Math.round(ms / 60_000))
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.round(mins / 60)
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`
}

/** "last sync 4 min ago": the newest good run of any of the source's jobs; null when none of them ever ran. */
export function lastSyncText(jobs: JobStatus[], source: SourceId, now: number): string | null {
  const own = jobs.filter(j => SOURCES[source].jobs.includes(j.name))
  if (!own.length) return null
  const times = own.map(j => (j.lastOk?.finishedAt ? Date.parse(j.lastOk.finishedAt) : NaN)).filter(t => !Number.isNaN(t))
  return times.length ? `last sync ${ago(now - Math.max(...times))}` : 'never synced'
}

type Pull = { configured: boolean; baseUrl: string | null; userId: string | null; file: string | null }
/** `/api/settings/status`: connection state only, never a key, secret or token. */
export type SettingsStatus = {
  wakatime: { configured: boolean; backfill: { done: boolean; oldest: string | null } }
  spotify: { clientConfigured: boolean; clientId: string | null; status: string; lastLiveAt: string | null }
  google: { clientConfigured: boolean; clientId: string | null; status: string }
  jellyfin: Pull & { reportingSince: string | null }
  immich: Pull
  kavita: Pull
  chirp: Pull
  opengym: Pull & { files: string[]; webUrl: string | null; disabled: boolean }
  screentime: { lastIngestAt: string | null; devices: { id: string; name: string; platform: string }[] }
  youtube: { keySet: boolean; import: { state: string; finishedAt?: string } }
  apps: { id: string; name: string; platform: string; lastHealthAt: string | null; lastScreentimeAt: string | null; expiry: AppExpiry | null }[]
}

export type AppExpiry = { expiresAt: string; daysLeft: number; warn: boolean }

/** The iPhone app's 7-day signature, for Settings › Account: when it runs out, and a warning from 2 days before. */
export function appSignatureText(e: AppExpiry | null): { line: string | null; badge: string | null } {
  if (!e) return { line: null, badge: null }
  const day = new Date(e.expiresAt).toLocaleDateString('en-GB', { timeZone: 'Africa/Nairobi', weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '')
  const badge = !e.warn ? null : e.daysLeft === 0 ? 'Re-sign today' : e.daysLeft === 1 ? 'Re-sign by tomorrow' : `Re-sign in ${e.daysLeft} days`
  return { line: `app signed until ${day}`, badge }
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** The Notion import's last report (the `notion-books` run's stats), as Imports shows it. */
export function notionReportLines(stats: Record<string, unknown> | null): string[] {
  if (!stats) return []
  if (stats.skipped === 'no-snapshot') return ['No Notion snapshot on the server to import.']
  const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : [])
  const num = (v: unknown) => (typeof v === 'number' ? v : 0)
  const added = list(stats.added)
  const merged = list(stats.merged)
  const notes = num(stats.notes)
  const highlights = num(stats.highlights)
  if (!added.length && !merged.length && !notes && !highlights) return ['Nothing new: every book was already here.']
  const lines = [
    `Added ${plural(added.length, 'book')}${added.length ? ` (${added.join(', ')})` : ''}; merged ${merged.length}${merged.length ? ` (${merged.join(', ')})` : ''}.`,
    `${plural(notes, 'note')} and ${plural(highlights, 'highlight')}; covers: ${num(stats.coversFromOpenLibrary)} from Open Library, ${num(stats.coversFromNotion)} from Notion.`,
  ]
  const unknown = list(stats.unknownToOpenLibrary)
  if (unknown.length) lines.push(`Open Library didn't know: ${unknown.join(', ')}.`)
  return lines
}
