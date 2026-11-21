import { createTestDb } from '../../helpers/db'
import { putSnapshot } from '../../../server/snapshots/store'
import { buildCodingInsights, CodingInsightsQuery, insightsSpan } from '../../../server/insights/coding/insights'

type Db = Awaited<ReturnType<typeof createTestDb>>

const day = (date: string, cats: Record<string, number>, ai: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({
  range: { date },
  grand_total: { total_seconds: Object.values(cats).reduce((a, b) => a + b, 0), ...ai },
  categories: Object.entries(cats).map(([name, total_seconds]) => ({ name, total_seconds })),
  ...extra,
})
const put = (db: Db, d: { range: { date: string } }) => putSnapshot(db, { source: 'wakatime', kind: 'summary', takenOn: d.range.date, data: d })

const span = (q: Record<string, string>, today: string) => insightsSpan(CodingInsightsQuery.parse(q), today)

test('insightsSpan: 365d is the last 365 days (the default); all starts at the first saved day', () => {
  expect(span({ range: '365d' }, '2026-11-19')).toEqual({ from: '2025-11-20', to: '2026-11-19' })
  expect(span({}, '2026-11-19')).toEqual({ from: '2025-11-20', to: '2026-11-19' })
  expect(span({ range: '30d' }, '2026-11-19')).toEqual({ from: '2026-10-21', to: '2026-11-19' })
  expect(span({ range: '180d' }, '2026-11-19').from).toBe('2026-05-24')
  expect(span({ range: 'all' }, '2026-11-19').from).toBe('2026-01-28')
})

test("an old ?range=year link still means the last 365 days", () => {
  expect(span({ range: 'year' }, '2026-11-21')).toEqual(span({ range: '365d' }, '2026-11-21'))
})

test('insights take ?from&to (it wins over ?range); at most 400 days, in order', () => {
  expect(span({ from: '2026-11-03', to: '2026-11-19', range: '30d' }, '2026-11-21')).toEqual({ from: '2026-11-03', to: '2026-11-19' })
  expect(CodingInsightsQuery.safeParse({ from: '2025-01-01', to: '2026-11-21' }).success).toBe(false)
  expect(CodingInsightsQuery.safeParse({ from: '2026-11-19', to: '2026-11-03' }).success).toBe(false)
})

test('days before the first snapshot are marked unsaved', async () => {
  const db = await createTestDb()
  await put(db, day('2026-01-28', { Coding: 600 }))
  await put(db, day('2026-01-30', { Coding: 300 }))
  const v = await buildCodingInsights(db, '2026-01-20', '2026-01-31')
  expect(v.days).toHaveLength(12)
  for (const d of v.days.slice(0, 8)) expect(d).toMatchObject({ saved: false, seconds: 0, aiShare: null })
  expect(v.days.slice(0, 8).map(d => d.date)).toEqual(['2026-01-20', '2026-01-21', '2026-01-22', '2026-01-23', '2026-01-24', '2026-01-25', '2026-01-26', '2026-01-27'])
  expect(v.days[8]).toMatchObject({ date: '2026-01-28', saved: true, seconds: 600, handSec: 600 })
  // A saved-era day with no summary is a day without coding, not an unsaved one.
  expect(v.days[9]).toMatchObject({ date: '2026-01-29', saved: true, seconds: 0 })
  expect(v.facts.dailyAvgSec).toBe(900 / 4) // over the 4 saved days in range
})

test('weekday averages split AI, other and hand time', async () => {
  const db = await createTestDb()
  // Mondays 16 and 9 Nov.
  await put(db, day('2026-11-16', { 'AI Coding': 600, Coding: 300, Debugging: 100, Browsing: 200 }))
  await put(db, day('2026-11-09', { 'AI Coding': 200, 'Writing Tests': 100, Building: 100, Meeting: 0 }))
  const v = await buildCodingInsights(db, '2026-11-09', '2026-11-16')
  expect(v.weekdays).toHaveLength(7)
  expect(v.weekdays[0]).toEqual({ ai: 400, other: 100, hand: 300 })
  expect(v.weekdays[1]).toEqual({ ai: 0, other: 0, hand: 0 })
  expect(v.aiVsYou.time).toEqual({ ai: 800, hand: 600 })
})

test('aiShare is AI lines over all lines, null without lines', async () => {
  const db = await createTestDb()
  await put(db, day('2026-11-16', { Coding: 60 }, { ai_additions: 30, ai_deletions: 0, human_additions: 10, human_deletions: 0, ai_model_costs: { Opus: 1.25 } }))
  await put(db, day('2026-11-17', { Coding: 60 }))
  const v = await buildCodingInsights(db, '2026-11-16', '2026-11-17')
  expect(v.days[0]).toMatchObject({ aiShare: 75, aiLines: 30, handLines: 10, aiCost: 1.25 })
  expect(v.days[1]!.aiShare).toBeNull()
  expect(v.aiVsYou.lines).toEqual({ aiAdd: 30, aiDel: 0, humanAdd: 10, humanDel: 0 })
})

test('longest streak counts consecutive days with any coding', async () => {
  const db = await createTestDb()
  for (const d of ['2026-11-01', '2026-11-02', '2026-11-04', '2026-11-05', '2026-11-06']) await put(db, day(d, { Coding: 60 }))
  await put(db, day('2026-11-03', { Coding: 0 }))
  const v = await buildCodingInsights(db, '2026-11-01', '2026-11-10')
  expect(v.facts.longestStreak).toEqual({ days: 3, from: '2026-11-04', to: '2026-11-06' })
  expect(v.facts.mostActive).toEqual({ date: '2026-11-01', seconds: 60 })
  expect(v.facts.totalSec).toBe(300)
})

test('models sum lines and cost across days', async () => {
  const db = await createTestDb()
  const m = (lines: number, cost: number) => ({ ai_model_breakdown: [{ name: 'Opus', lines, cost, input_tokens: 1, output_tokens: 2, cached_input_tokens: 3 }] })
  await put(db, day('2026-11-16', { Coding: 1 }, m(100, 1.5), { languages: [{ name: 'Go', total_seconds: 5 }, { name: 'Vue', total_seconds: 9 }], projects: [{ name: 'p', total_seconds: 1 }], operating_systems: [{ name: 'Mac', total_seconds: 1 }] }))
  await put(db, day('2026-11-17', { Coding: 1 }, m(50, 0.5), { languages: [{ name: 'Go', total_seconds: 5 }] }))
  const v = await buildCodingInsights(db, '2026-11-16', '2026-11-17')
  expect(v.models).toEqual([{ name: 'Opus', lines: 150, inTokens: 2, outTokens: 4, cost: 2 }])
  expect(v.facts.topLanguages).toEqual(['Go', 'Vue'])
  expect(v.facts.topProjects).toEqual(['p'])
  expect(v.facts.topOs).toBe('Mac')
})
