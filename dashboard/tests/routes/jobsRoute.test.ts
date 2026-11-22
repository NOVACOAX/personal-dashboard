import type { Db } from '../../server/db/client'
import { jobRun } from '../../server/db/schema'
import { createTestDb } from '../helpers/db'
import { callRoute } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))

// A job that waits until the test lets it finish, so it can be caught "running".
const gate = vi.hoisted(() => ({ release: () => {} }))
vi.mock('../../server/jobs/registry', async () => {
  const { defineJob } = await import('../../server/jobs/runner')
  return {
    jobs: [
      defineJob({ name: 'kavita-reading', cron: '* * * * *', run: () => new Promise((r) => { gate.release = () => r({ saved: 1 }) }) }),
      defineJob({ name: 'notion-books', cron: '0 0 1 1 *', manual: true, run: async () => ({}) }),
      defineJob({ name: 'job-history-prune', cron: '0 3 * * *', run: async () => ({}) }),
    ],
  }
})

const statuses: number[] = []
;(globalThis as Record<string, unknown>).setResponseStatus = (_e: unknown, code: number) => { statuses.push(code) }

type Row = { name: string; source: string | null; manual?: boolean; failingSince: string | null; lastRun: { ok: boolean | null } | null }
const list = () => callRoute<Row[]>('../../server/api/jobs/index.get.ts', { params: {} })
const at = (iso: string) => new Date(iso)

async function runs(job: string, rows: [string, boolean][]) {
  for (const [iso, ok] of rows) {
    await db.insert(jobRun).values({ job, startedAt: at(iso), finishedAt: at(iso), ok, error: ok ? null : 'fetch failed' })
  }
}

beforeEach(async () => { db = await createTestDb(); statuses.length = 0 })

test('failingSince is the first failure after the last success', async () => {
  await runs('kavita-reading', [['2026-11-21T09:00:00Z', false], ['2026-11-21T10:00:00Z', true], ['2026-11-21T10:01:00Z', false], ['2026-11-21T10:02:00Z', false]])
  const row = (await list()).find(r => r.name === 'kavita-reading')!
  expect(new Date(row.failingSince!).toISOString()).toBe('2026-11-21T10:01:00.000Z')
  expect(row.source).toBe('kavita')
})

test('failingSince is the first failure ever when there was never a success', async () => {
  await runs('kavita-reading', [['2026-11-21T09:00:00Z', false], ['2026-11-21T10:00:00Z', false]])
  const row = (await list()).find(r => r.name === 'kavita-reading')!
  expect(new Date(row.failingSince!).toISOString()).toBe('2026-11-21T09:00:00.000Z')
})

test('failingSince is null when the latest run is ok', async () => {
  await runs('kavita-reading', [['2026-11-21T09:00:00Z', false], ['2026-11-21T10:00:00Z', true]])
  const rows = await list()
  expect(rows.find(r => r.name === 'kavita-reading')!.failingSince).toBeNull()
  // No runs at all: nothing failing either; house-keeping has no source; a manual job says so.
  expect(rows.find(r => r.name === 'job-history-prune')).toMatchObject({ source: null, failingSince: null, lastRun: null })
  expect(rows.find(r => r.name === 'notion-books')).toMatchObject({ source: 'notion', manual: true })
})

test('try again while running', async () => {
  const { runJob, isRunning } = await import('../../server/jobs/runner')
  const { jobs } = await import('../../server/jobs/registry')
  const first = runJob(db, jobs[0]!)
  await vi.waitFor(() => expect(isRunning('kavita-reading')).toBe(true))

  const res = await callRoute('../../server/api/jobs/[name]/run.post.ts', { params: { name: 'kavita-reading' } })
  expect(res).toEqual({ ok: false, running: true })
  expect(statuses).toEqual([409])
  expect(await db.select().from(jobRun)).toHaveLength(1)

  gate.release()
  expect(await first).toEqual({ ok: true, stats: { saved: 1 } })
  expect(isRunning('kavita-reading')).toBe(false)
})

test('try again when idle runs the job and returns its result', async () => {
  const res = await callRoute('../../server/api/jobs/[name]/run.post.ts', { params: { name: 'notion-books' } })
  expect(res).toEqual({ ok: true, stats: {} })
  expect(statuses).toEqual([])
})

test('a running job also carries its latest finished run', async () => {
  await runs('kavita-reading', [['2026-11-21T10:00:00Z', true], ['2026-11-21T10:01:00Z', false]])
  await db.insert(jobRun).values({ job: 'kavita-reading', startedAt: at('2026-11-21T10:02:00Z') })
  const row = (await list()).find(r => r.name === 'kavita-reading') as Row & { lastFinished: { ok: boolean; error: string } | null }
  expect(row.lastRun!.ok).toBeNull()
  expect(row.lastFinished).toMatchObject({ ok: false, error: 'fetch failed' })
  expect(new Date(row.failingSince!).toISOString()).toBe('2026-11-21T10:01:00.000Z')
})
