import { createTestDb } from '../../helpers/db'
import { type NewEvent, upsertEvents } from '../../../server/events/store'
import { putSnapshot } from '../../../server/snapshots/store'
import { buildCodingProject, projectNameParam } from '../../../server/insights/coding/project'

const at = (date: string, hm: string) => new Date(`${date}T${hm}:00+03:00`)
const dur = (date: string, s: string, e: string, project: string, extra: Record<string, unknown> = {}): NewEvent => ({
  source: 'wakatime', kind: 'coding', startAt: at(date, s), endAt: at(date, e), externalId: `${date}:${project}:${s}`, data: { project, ...extra },
})
const projDay = (date: string, files: [string, number][], branches: [string, number][]) => ({
  range: { date },
  grand_total: { total_seconds: files.reduce((n, f) => n + f[1], 0) },
  categories: [{ name: 'Coding', total_seconds: 100 }],
  languages: [{ name: 'TypeScript', total_seconds: 100 }],
  editors: [{ name: 'VS Code', total_seconds: 100 }],
  entities: files.map(([name, s]) => ({ name, total_seconds: s, type: 'file' })),
  branches: branches.map(([name, s]) => ({ name, total_seconds: s })),
})

test('project files and branches sum over the range', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    dur('2026-11-17', '09:00', '10:00', 'dash', { ai_additions: 30, human_additions: 10 }),
    dur('2026-11-18', '09:00', '09:30', 'dash'),
    dur('2026-11-18', '10:00', '11:00', 'other'),
  ])
  await putSnapshot(db, { source: 'wakatime', kind: 'project:dash', takenOn: '2026-11-17', data: projDay('2026-11-17', [['/a/x.ts', 100], ['/a/y.ts', 50]], [['main', 150]]) })
  await putSnapshot(db, { source: 'wakatime', kind: 'project:dash', takenOn: '2026-11-18', data: projDay('2026-11-18', [['/a/x.ts', 20]], [['main', 10], ['feat', 10]]) })
  const p = (await buildCodingProject(db, 'dash', '2026-11-17', '2026-11-18'))!
  expect(p.name).toBe('dash')
  expect(p.totalSec).toBe(5400)
  expect(p.perDay).toEqual([{ date: '2026-11-17', seconds: 3600 }, { date: '2026-11-18', seconds: 1800 }])
  expect(p.files).toEqual([{ path: '/a/x.ts', seconds: 120 }, { path: '/a/y.ts', seconds: 50 }])
  expect(p.branches).toEqual([{ name: 'main', seconds: 160 }, { name: 'feat', seconds: 10 }])
  expect(p.filesSaved).toBe(true)
  expect(p.languages).toEqual([{ name: 'TypeScript', seconds: 200 }])
  expect(p.ai).toMatchObject({ aiLines: 30, humanLines: 10, drivenPct: 75 })
})

test('a project with events but no saved files says so', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [dur('2026-11-18', '09:00', '09:30', 'dash')])
  const p = (await buildCodingProject(db, 'dash', '2026-11-18', '2026-11-18'))!
  expect(p.filesSaved).toBe(false)
  expect(p.files).toEqual([])
})

test('project names with spaces and slashes round-trip', async () => {
  expect(projectNameParam('MAgPIE%20Studio%20Campaign')).toBe('MAgPIE Studio Campaign')
  expect(projectNameParam('audio%2Fv2')).toBe('audio/v2')
  expect(projectNameParam('50%25%20done')).toBe('50% done') // decoded once only
  expect(projectNameParam('bad%E0%A4%A')).toBeNull()

  const db = await createTestDb()
  await upsertEvents(db, [dur('2026-11-18', '09:00', '09:30', 'MAgPIE Studio Campaign'), dur('2026-11-18', '10:00', '10:30', 'audio/v2')])
  expect((await buildCodingProject(db, projectNameParam('MAgPIE%20Studio%20Campaign')!, '2026-11-18', '2026-11-18'))!.name).toBe('MAgPIE Studio Campaign')
  expect((await buildCodingProject(db, projectNameParam('audio%2Fv2')!, '2026-11-18', '2026-11-18'))!.totalSec).toBe(1800)
})

test('unknown project is 404', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [dur('2026-11-18', '09:00', '09:30', 'dash')])
  expect(await buildCodingProject(db, 'nope', '2026-11-18', '2026-11-18')).toBeNull()
  expect(await buildCodingProject(db, 'dash', '2026-11-10', '2026-11-11')).toBeNull()
})
