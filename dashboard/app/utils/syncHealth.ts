import { SOURCES, type SourceId } from '~~/shared/sources'
import { diagnose, type Diagnosis, type JobStatus } from './diagnose'

export type SyncJob = { name?: string; cron?: string; manual?: boolean; lastRun: { finishedAt: string | null; ok: boolean | null; startedAt?: string; error?: string | null } | null; failingSince?: string | null }
export type SyncHealth = { warn: boolean; text: string }

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function ago(ms: number): string {
  const mins = Math.max(0, Math.round(ms / 60_000))
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.round(mins / 60)
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`
}

/**
 * Overall sync health for the sidebar footer, from the `/api/jobs` rows.
 * Priority: failing, then never-ran, then still-running. Only when every job's latest run succeeded
 * does it say "All sources synced", dated by the job that synced longest ago.
 */
export function syncHealth(jobs: SyncJob[], now: number): SyncHealth {
  if (!jobs.length) return { warn: false, text: 'Checking sync…' }
  // Failing as the pages see it: a restart cut-off or a minute job's short blip doesn't count.
  const failing = jobs.filter(j => j.lastRun?.ok === false && diagnose(asStatus(j), now)).length
  if (failing) return { warn: true, text: `${plural(failing, 'source', 'sources')} failing` }
  const never = jobs.filter(j => !j.lastRun).length
  if (never === jobs.length) return { warn: false, text: 'Waiting for the first sync' }
  if (never) return { warn: false, text: `${plural(never, 'source', 'sources')} not synced yet` }
  const running = jobs.filter(j => j.lastRun?.ok === null).length
  if (running) return { warn: false, text: `Syncing ${plural(running, 'source', 'sources')}…` }
  const times = jobs.map(j => (j.lastRun?.finishedAt ? Date.parse(j.lastRun.finishedAt) : NaN)).filter(t => !Number.isNaN(t))
  if (!times.length) return { warn: false, text: 'All sources synced' }
  return { warn: false, text: `All sources synced ${ago(now - Math.min(...times))}` }
}

function asStatus(j: SyncJob): JobStatus {
  const r = j.lastRun
  return {
    name: j.name ?? '', cron: j.cron ?? '', source: null, manual: j.manual, lastOk: null, failingSince: j.failingSince ?? null,
    lastRun: r ? { startedAt: r.startedAt ?? r.finishedAt ?? '', finishedAt: r.finishedAt, ok: r.ok, error: r.error ?? null, stats: null } : null,
  }
}

const RANK = { bad: 3, warn: 2, info: 1 } as const satisfies Record<Diagnosis['tone'], number>

/** A source's diagnosis: the worst of its jobs' (bad > warn > info); a tie goes to the job named first in the registry. */
export function sourceDiagnosis(jobs: JobStatus[], source: SourceId, now: number, opts: { inSettings?: boolean } = {}): { d: Diagnosis; job: JobStatus } | null {
  let worst: { d: Diagnosis; job: JobStatus } | null = null
  for (const name of SOURCES[source].jobs) {
    const job = jobs.find(j => j.name === name)
    const d = job ? diagnose(job, now, opts) : null
    if (d && job && (!worst || RANK[d.tone] > RANK[worst.d.tone])) worst = { d, job }
  }
  return worst
}

/** For a whole page: one diagnosis per source it reads that has something to say, in the order given. */
export function pageDiagnoses(jobs: JobStatus[], sources: SourceId[], now: number): { source: SourceId; d: Diagnosis }[] {
  return sources.flatMap((source) => {
    const found = sourceDiagnosis(jobs, source, now)
    return found ? [{ source, d: found.d }] : []
  })
}

/**
 * The line a Today card shows when its source is failing: what's wrong, and when it last synced well, so the
 * card's numbers read as "up to then". null while the source is fine, running, or not known.
 */
export function sourceSyncNote(jobs: JobStatus[], source: SourceId, now: number): string | null {
  const found = sourceDiagnosis(jobs, source, now)
  if (!found) return null
  if (found.job.lastRun?.ok) return found.d.title
  const at = found.job.lastOk?.finishedAt ? Date.parse(found.job.lastOk.finishedAt) : NaN
  return `${found.d.title} · ${Number.isNaN(at) ? 'it has never synced' : `last good sync ${ago(now - at)}`}`
}
