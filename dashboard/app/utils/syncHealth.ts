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
