import { and, eq, min } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '../../db/client'
import { snapshot } from '../../db/schema'
import { addDays } from '../../lib/dates'
import { FIRST_SAVED_DAY } from '../../sources/wakatime/extras'
import { weekdayAverages } from './overview'
import { datesBetween, spanQuery } from './range'
import { readDaySummaries, sumModels, sumNamed } from './summaries'
import type { CodingInsights, CodingInsightsDay, DaySummary } from '../../../shared/types/coding'

// "year" was the last 365 days before it was renamed 365d; old links keep working.
const InsightsPreset = z.enum(['30d', '180d', '365d', 'year', 'all']).transform(r => (r === 'year' ? '365d' : r))
export const CodingInsightsQuery = spanQuery(InsightsPreset, '365d')

/** 365d = the last 365 days; all = from the first day the dashboard saved; or the days asked for. */
export function insightsSpan(q: z.infer<typeof CodingInsightsQuery>, today: string): { from: string; to: string } {
  if (!('range' in q)) return { from: q.from, to: q.to }
  const back = { '30d': 30, '180d': 180, '365d': 365 } as const
  return { from: q.range === 'all' ? FIRST_SAVED_DAY : addDays(today, -(back[q.range] - 1)), to: today }
}

const AI_CATEGORY = 'AI Coding'
const HAND_CATEGORIES = new Set(['Coding', 'Debugging', 'Building', 'Writing Tests'])
const TOP = 3

const share = (ai: number, hand: number) => (ai + hand ? Math.round((ai / (ai + hand)) * 1000) / 10 : null)

function dayOf(date: string, saved: boolean, s: DaySummary | undefined): CodingInsightsDay {
  if (!s) return { date, saved, seconds: 0, aiShare: null, handSec: 0, handLines: 0, aiSec: 0, aiLines: 0, aiCost: 0 }
  const aiSec = s.categories.filter(c => c.name === AI_CATEGORY).reduce((n, c) => n + c.seconds, 0)
  const handSec = s.categories.filter(c => HAND_CATEGORIES.has(c.name)).reduce((n, c) => n + c.seconds, 0)
  const aiLines = s.ai.aiAdd + s.ai.aiDel
  const handLines = s.ai.humanAdd + s.ai.humanDel
  return { date, saved, seconds: s.seconds, aiShare: share(aiLines, handLines), handSec, handLines, aiSec, aiLines, aiCost: s.ai.cost }
}

/**
 * The Insights page over `from`..`to`: one entry per day for the year heatmaps (days before the first
 * saved summary are `saved: false`, never 0), weekday averages split into AI / other / by hand, AI
 * against you, the models table and a few facts. AI time is the "AI Coding" category; by hand is Coding,
 * Debugging, Building and Writing Tests; other is the rest.
 */
export async function buildCodingInsights(db: Db, from: string, to: string): Promise<CodingInsights> {
  const [summaries, [first]] = await Promise.all([
    readDaySummaries(db, from, to),
    db.select({ first: min(snapshot.takenOn) }).from(snapshot).where(and(eq(snapshot.source, 'wakatime'), eq(snapshot.kind, 'summary'))),
  ])
  const firstSaved = first?.first ?? null
  const byDate = new Map(summaries.map(s => [s.date, s]))
  const days = datesBetween(from, to).map(date => dayOf(date, firstSaved !== null && date >= firstSaved, byDate.get(date)))
  const saved = days.filter(d => d.saved)

  const wk = (pick: (d: CodingInsightsDay) => number) => weekdayAverages(new Map(saved.map(d => [d.date, pick(d)])))
  const ai = wk(d => d.aiSec)
  const hand = wk(d => d.handSec)
  const other = wk(d => Math.max(0, d.seconds - d.aiSec - d.handSec))

  let mostActive: CodingInsights['facts']['mostActive'] = null
  let longest: CodingInsights['facts']['longestStreak'] = null
  let runFrom: string | null = null
  let runDays = 0
  for (const d of days) {
    if (d.seconds > 0 && (!mostActive || d.seconds > mostActive.seconds)) mostActive = { date: d.date, seconds: d.seconds }
    if (d.seconds > 0) {
      if (runDays === 0) runFrom = d.date
      runDays++
      if (!longest || runDays > longest.days) longest = { days: runDays, from: runFrom!, to: d.date }
    } else runDays = 0
  }

  const totalSec = days.reduce((n, d) => n + d.seconds, 0)
  const top = (lists: DaySummary['languages'][]) => sumNamed(lists).slice(0, TOP).map(x => x.name)
  return {
    days,
    weekdays: ai.map((a, i) => ({ ai: a, other: other[i]!, hand: hand[i]! })),
    aiVsYou: {
      time: { ai: saved.reduce((n, d) => n + d.aiSec, 0), hand: saved.reduce((n, d) => n + d.handSec, 0) },
      lines: {
        aiAdd: summaries.reduce((n, s) => n + s.ai.aiAdd, 0),
        aiDel: summaries.reduce((n, s) => n + s.ai.aiDel, 0),
        humanAdd: summaries.reduce((n, s) => n + s.ai.humanAdd, 0),
        humanDel: summaries.reduce((n, s) => n + s.ai.humanDel, 0),
      },
    },
    models: sumModels(summaries.map(s => s.ai.models)),
    facts: {
      totalSec,
      dailyAvgSec: saved.length ? totalSec / saved.length : 0,
      mostActive,
      topLanguages: top(summaries.map(s => s.languages)),
      topProjects: top(summaries.map(s => s.projects)),
      topOs: sumNamed(summaries.map(s => s.os))[0]?.name ?? null,
      longestStreak: longest,
    },
  }
}
