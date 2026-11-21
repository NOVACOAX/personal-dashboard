import { createTestDb } from '../../helpers/db'
import { type NewEvent, upsertEvents } from '../../../server/events/store'
import { putSnapshot } from '../../../server/snapshots/store'
import { codingSpan } from '../../../server/insights/coding/range'
import { readDaySummaries } from '../../../server/insights/coding/summaries'
import { buildCodingOverview } from '../../../server/insights/coding/overview'
import summaries from '../../fixtures/wakatime/summaries.json'

type Db = Awaited<ReturnType<typeof createTestDb>>
const at = (date: string, hm: string) => new Date(`${date}T${hm}:00+03:00`)

/** A summary day like WakaTime's, with AI fields on grand_total. */
const aiDay = (date: string, extra: Record<string, unknown> = {}) => ({
  range: { date },
  grand_total: {
    total_seconds: 3600, ai_additions: 12546, ai_deletions: 129, human_additions: 0, human_deletions: 0,
    ai_input_tokens: 100, ai_output_tokens: 50, ai_cached_input_tokens: 1000, ai_sessions: 3, ai_prompt_events_total: 9,
    ai_model_costs: { Opus: 2.5, Sonnet: 0.25 },
    ai_model_breakdown: [
      { name: 'Opus', lines: 12675, cost: 2.5, input_tokens: 90, output_tokens: 45, cached_input_tokens: 900 },
      { name: 'Sonnet', lines: 0, cost: 0.25, input_tokens: 10, output_tokens: 5, cached_input_tokens: 100 },
    ],
    ...extra,
  },
  projects: [{ name: 'dash', total_seconds: 3600 }],
  languages: [{ name: 'TypeScript', total_seconds: 3000 }, { name: 'Vue', total_seconds: 600 }],
  editors: [{ name: 'VS Code', total_seconds: 3600 }],
  operating_systems: [{ name: 'Mac', total_seconds: 3600 }],
  machines: [{ name: 'Laptop', total_seconds: 3600 }],
  categories: [{ name: 'AI Coding', total_seconds: 2400 }, { name: 'Coding', total_seconds: 1200 }],
})

const putDay = (db: Db, day: { range: { date: string } }) => putSnapshot(db, { source: 'wakatime', kind: 'summary', takenOn: day.range.date, data: day })

const dur = (date: string, s: string, e: string, project: string, extra: Record<string, unknown> = {}): NewEvent => ({
  source: 'wakatime', kind: 'coding', startAt: at(date, s), endAt: at(date, e), externalId: `${date}:${project}:${s}`, data: { project, ...extra },
})

test('codingSpan 7d covers the last seven days and the seven before', () => {
  expect(codingSpan({ range: '7d' }, '2026-11-19')).toEqual({ from: '2026-11-13', to: '2026-11-19', prevFrom: '2026-11-06', prevTo: '2026-11-12', all: false })
  expect(codingSpan({ range: 'today' }, '2026-11-19')).toEqual({ from: '2026-11-19', to: '2026-11-19', prevFrom: '2026-11-18', prevTo: '2026-11-18', all: false })
  expect(codingSpan({ range: 'all' }, '2026-11-19')).toMatchObject({ from: '2026-01-28', all: true })
  expect(codingSpan({ range: 'year' }, '2026-11-19').from).toBe('2026-01-01')
})

test('readDaySummaries reads the fixture day with missing AI fields as 0', async () => {
  const db = await createTestDb()
  await putDay(db, summaries.data[0]!)
  const [d] = await readDaySummaries(db, '2026-11-16', '2026-11-16')
  expect(d).toMatchObject({ date: '2026-11-16', seconds: 1500.5, editors: [{ name: 'VS Code', seconds: 1500.5 }], os: [{ name: 'Mac', seconds: 1500.5 }] })
  expect(d!.ai).toMatchObject({ aiAdd: 0, humanAdd: 0, cost: 0, models: [] })
})

test('overview sums projects and AI fields over the range', async () => {
  const db = await createTestDb()
  await putDay(db, aiDay('2026-11-18'))
  await putDay(db, aiDay('2026-11-19', { total_seconds: 1800 }))
  await upsertEvents(db, [
    dur('2026-11-18', '09:00', '10:00', 'dash', { ai_additions: 10, ai_deletions: 2, human_additions: 4, human_deletions: 0, ai_model_costs: { Opus: 1.5 }, ai_sessions: 1, ai_prompt_events_total: 3, ai_input_tokens: 5, ai_output_tokens: 7 }),
    dur('2026-11-19', '09:00', '09:30', 'dash', { ai_model_costs: { Opus: 0.5 } }),
  ])
  const r = codingSpan({ range: '7d' }, '2026-11-19')
  const o = await buildCodingOverview(db, r.from, r.to, r.prevFrom, r.prevTo, '2026-11-19')
  expect(o.totalSec).toBe(5400)
  expect(o.todaySec).toBe(1800)
  expect(o.dailyAvgSec).toBeCloseTo(5400 / 7)
  expect(o.mostActive).toEqual({ date: '2026-11-18', seconds: 3600 })
  expect(o.ai.cost).toBeCloseTo(5.5) // (2.5 + 0.25) per day, two days
  expect(o.ai).toMatchObject({ aiLines: 2 * 12675, humanLines: 0, inTokens: 200, outTokens: 100, cachedTokens: 2000, review: null, followUp: null })
  expect(o.models.map(m => m.name)).toEqual(['Opus', 'Sonnet'])
  expect(o.models[0]).toMatchObject({ lines: 25350, cost: 5 })
  expect(o.languages).toEqual([{ name: 'TypeScript', seconds: 6000 }, { name: 'Vue', seconds: 1200 }])
  expect(o.categories[0]).toEqual({ name: 'AI Coding', seconds: 4800 })
  expect(o.projects).toEqual([{ name: 'dash', seconds: 5400, aiPct: 75, aiChanges: 12, humanChanges: 4, prompts: 3, sessions: 1, tokens: 12, cost: 2 }])
  expect(o.projectsByDay).toHaveLength(7)
  expect(o.projectsByDay.find(d => d.date === '2026-11-18')!.seconds).toEqual({ dash: 3600 })
  expect(o.aiByDay.find(d => d.date === '2026-11-19')).toEqual({ date: '2026-11-19', aiAdd: 12546, aiDel: 129, humanAdd: 0, humanDel: 0 })
  expect(o.weekdays).toHaveLength(7)
  expect(o.weekdays[2]).toBe(3600) // Wednesday 18 Nov, the only Wednesday in the range
  expect(o.colors.projects).toEqual({ dash: 0 })
  expect(o.colors.languages).toEqual({ TypeScript: 0, Vue: 1 })
})

test('drivenPct is AI lines over all lines', async () => {
  const db = await createTestDb()
  await putDay(db, aiDay('2026-11-19'))
  const o = await buildCodingOverview(db, '2026-11-19', '2026-11-19', '2026-11-18', '2026-11-18', '2026-11-19')
  expect(o.ai.drivenPct).toBe(100)
  expect(o.ai.aiLines).toBe(12675)
})

test('drivenPct is 0 with no lines at all', async () => {
  const db = await createTestDb()
  const o = await buildCodingOverview(db, '2026-11-19', '2026-11-19', '2026-11-18', '2026-11-18', '2026-11-19')
  expect(o.ai.drivenPct).toBe(0)
  expect(o.mostActive).toBeNull()
  expect(o.totalSec).toBe(0)
})

test('overview tolerates days missing either source', async () => {
  const db = await createTestDb()
  // 17th: a summary only. 18th: events only.
  await putDay(db, { ...aiDay('2026-11-17'), projects: [{ name: 'side', total_seconds: 3600 }] })
  await upsertEvents(db, [dur('2026-11-18', '09:00', '09:20', 'dash')])
  const o = await buildCodingOverview(db, '2026-11-17', '2026-11-18', '2026-11-15', '2026-11-16', '2026-11-18')
  expect(o.projectsByDay).toEqual([
    { date: '2026-11-17', seconds: { side: 3600 } },
    { date: '2026-11-18', seconds: { dash: 1200 } },
  ])
  expect(o.totalSec).toBe(4800)
  expect(o.projects.map(p => p.name)).toEqual(['side', 'dash'])
})

test('previous period total compares with the equal span before', async () => {
  const db = await createTestDb()
  await putDay(db, aiDay('2026-11-10', { total_seconds: 600 }))
  const r = codingSpan({ range: '7d' }, '2026-11-19')
  const o = await buildCodingOverview(db, r.from, r.to, r.prevFrom, r.prevTo, '2026-11-19')
  expect(o.prevTotalSec).toBe(600)
})

test('opening one project never takes a colour from a busier project that is not on the page', async () => {
  const { codingColors } = await import('../../../server/insights/coding/overview')
  const { getSetting } = await import('../../../server/settings/store')
  const db = await createTestDb()
  // Eight busy projects hold the slots; a ninth has a few minutes.
  const busy = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
  await upsertEvents(db, [
    ...busy.map((p, i) => dur('2026-11-18', `0${i}:00`, `0${i}:50`, p)),
    dur('2026-11-18', '10:00', '10:05', 'tiny'),
  ])
  await codingColors(db, '2026-11-19', busy, [])
  const before = await getSetting<Record<string, number>>(db, 'ui.colors.projects')
  // The project page asks only for its own project.
  const out = await codingColors(db, '2026-11-19', ['tiny'], [])
  expect(out.projects.tiny).toBeNull()
  expect(await getSetting(db, 'ui.colors.projects')).toEqual(before)
})
