import { createTestDb } from '../helpers/db'
import { jobRun } from '../../server/db/schema'
import { runJob } from '../../server/jobs/runner'
import { jobRunPrune } from '../../server/jobs/prune'
import { jobs } from '../../server/jobs/registry'
import { LIVE_JOBS } from '../../server/jobs/freshen'

const NOW = new Date('2026-11-21T12:00:00Z')
const HOUR = 3_600_000

test('minute jobs keep a day of successful runs; other jobs a week; failures 90 days', async () => {
  const db = await createTestDb()
  const at = (h: number) => new Date(NOW.getTime() - h * HOUR)
  await db.insert(jobRun).values([
    { job: 'spotify-live', startedAt: at(48), ok: true },
    { job: 'spotify-live', startedAt: at(3), ok: true },
    { job: 'spotify-live', startedAt: at(48), ok: false },
    { job: 'wakatime-recent', startedAt: at(48), ok: true },
    { job: 'wakatime-recent', startedAt: at(3), ok: true },
  ])
  const res = await runJob(db, jobRunPrune, { now: () => NOW })
  expect(res.stats).toEqual({ removed: 1 })
  const left = (await db.select().from(jobRun)).filter(r => r.job !== 'job-history-prune')
    .map(r => `${r.job}:${(NOW.getTime() - r.startedAt.getTime()) / HOUR}h:${r.ok}`).sort()
  expect(left).toEqual(['spotify-live:3h:true', 'spotify-live:48h:false', 'wakatime-recent:3h:true', 'wakatime-recent:48h:true'])
})

test('the server sources and live samples are pulled every minute', () => {
  for (const name of LIVE_JOBS) expect(jobs.find(j => j.name === name)?.cron, name).toBe('* * * * *')
})

test('a minute job failing for days keeps its last good run (cards say when it last synced); its failures keep a week', async () => {
  const db = await createTestDb()
  const at = (h: number) => new Date(NOW.getTime() - h * HOUR)
  await db.insert(jobRun).values([
    { job: 'kavita-reading', startedAt: at(72), ok: true },
    { job: 'kavita-reading', startedAt: at(71), ok: true },
    { job: 'kavita-reading', startedAt: at(70), ok: false },
    { job: 'kavita-reading', startedAt: at(24 * 8), ok: false },
    { job: 'kavita-reading', startedAt: at(1), ok: false },
  ])
  await runJob(db, jobRunPrune, { now: () => NOW })
  const left = (await db.select().from(jobRun)).filter(r => r.job === 'kavita-reading')
    .map(r => `${(NOW.getTime() - r.startedAt.getTime()) / HOUR}h:${r.ok}`).sort()
  expect(left).toEqual(['1h:false', '70h:false', '71h:true'])
})

test('coding is synced from WakaTime every 5 minutes, so Today\'s Coding row keeps up', () => {
  expect(jobs.find(j => j.name === 'wakatime-recent')?.cron).toBe('*/5 * * * *')
})
