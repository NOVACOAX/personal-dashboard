export type SyncJob = { lastRun: { finishedAt: string | null; ok: boolean | null } | null }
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
  const failing = jobs.filter(j => j.lastRun?.ok === false).length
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

export type SourceJob = { name: string; lastRun: { ok: boolean | null } | null; lastOk?: { finishedAt: string | null } | null }

/**
 * The line a Today card shows when the job that feeds it is failing: when it last synced well, so the card's
 * numbers can be read as "up to then". null while the job is fine, running, or not known.
 */
export function sourceSyncNote(jobs: SourceJob[], jobName: string, now: number): string | null {
  const job = jobs.find(j => j.name === jobName)
  if (job?.lastRun?.ok !== false) return null
  const at = job.lastOk?.finishedAt ? Date.parse(job.lastOk.finishedAt) : NaN
  return Number.isNaN(at) ? 'Sync failing · it has never synced' : `Sync failing · last good sync ${ago(now - at)}`
}

/** For a whole page: one line per failing source it reads (job name → what to call it), in the order given. */
export function pageSyncNotes(jobs: SourceJob[], sources: Record<string, string>, now: number): string[] {
  return Object.entries(sources).flatMap(([job, label]) => {
    const note = sourceSyncNote(jobs, job, now)
    return note ? [`${label} ${note.charAt(0).toLowerCase()}${note.slice(1)}`] : []
  })
}
