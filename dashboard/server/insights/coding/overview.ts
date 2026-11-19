import type { Db } from '../../db/client'
import { addDays } from '../../lib/dates'
import { colorsFor } from '../colors'
import { codingSpans } from './events'
import { datesBetween } from './range'
import { readDaySummaries, sumModels, sumNamed } from './summaries'
import type { AiTotals, CodingAi, CodingOverview, CodingProjectCard, DaySummary } from '../../../shared/types/coding'
import type { CodingSpan } from './events'

const COLOR_WINDOW_DAYS = 90

/** Seconds per project for each date: duration events where the day has them, else the day summary's projects. */
export function projectSecondsByDay(dates: string[], summaries: DaySummary[], spans: CodingSpan[]): Map<string, Record<string, number>> {
  const out = new Map<string, Record<string, number>>(dates.map(d => [d, {}]))
  const withEvents = new Set<string>()
  for (const s of spans) {
    const day = out.get(s.date)
    if (!day) continue
    withEvents.add(s.date)
    day[s.project] = (day[s.project] ?? 0) + s.seconds
  }
  for (const sum of summaries) {
    const day = out.get(sum.date)
    if (!day || withEvents.has(sum.date)) continue
    for (const p of sum.projects) day[p.name] = (day[p.name] ?? 0) + p.seconds
  }
  return out
}

/** A day's total: the summary's when saved, else the sum of its duration events. */
export function dayTotals(dates: string[], summaries: DaySummary[], byDay: Map<string, Record<string, number>>): Map<string, number> {
  const sums = new Map(summaries.map(s => [s.date, s.seconds]))
  return new Map(dates.map(d => [d, sums.get(d) ?? Object.values(byDay.get(d) ?? {}).reduce((a, b) => a + b, 0)]))
}

export function addAi(list: AiTotals[]): AiTotals {
  const t: AiTotals = { aiAdd: 0, aiDel: 0, humanAdd: 0, humanDel: 0, inTokens: 0, outTokens: 0, cachedTokens: 0, cost: 0, sessions: 0, prompts: 0, models: [] }
  for (const a of list) {
    t.aiAdd += a.aiAdd; t.aiDel += a.aiDel; t.humanAdd += a.humanAdd; t.humanDel += a.humanDel
    t.inTokens += a.inTokens; t.outTokens += a.outTokens; t.cachedTokens += a.cachedTokens
    t.cost += a.cost; t.sessions += a.sessions; t.prompts += a.prompts
  }
  t.models = sumModels(list.map(a => a.models))
  return t
}

/** The AI card: AI-driven share of changed lines, tokens and cost. Review and follow-up are not in WakaTime's API. */
export function aiCard(t: AiTotals): CodingAi {
  const aiLines = t.aiAdd + t.aiDel
  const humanLines = t.humanAdd + t.humanDel
  return {
    drivenPct: aiLines + humanLines ? Math.round((aiLines / (aiLines + humanLines)) * 1000) / 10 : 0,
    aiLines, humanLines,
    inTokens: t.inTokens, outTokens: t.outTokens, cachedTokens: t.cachedTokens,
    cost: Math.round(t.cost * 10_000) / 10_000,
    review: null,
    followUp: null,
  }
}

/** Mon..Sun average of `totals` over the dates of each weekday. */
export function weekdayAverages(totals: Map<string, number>): number[] {
  const sum = Array(7).fill(0) as number[]
  const n = Array(7).fill(0) as number[]
  for (const [date, sec] of totals) {
    const i = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7
    sum[i]! += sec
    n[i]!++
  }
  return sum.map((s, i) => (n[i] ? s / n[i]! : 0))
}

/** Stable colours for the projects and languages shown, ranked by their time over the last 90 days. */
export async function codingColors(db: Db, today: string, projects: string[], languages: string[]) {
  const from = addDays(today, -(COLOR_WINDOW_DAYS - 1))
  const [sums, spans] = await Promise.all([readDaySummaries(db, from, today), codingSpans(db, from, today)])
  const projMin = new Map<string, number>()
  for (const s of spans) projMin.set(s.project, (projMin.get(s.project) ?? 0) + s.seconds / 60)
  const langMin = new Map(sumNamed(sums.map(s => s.languages)).map(l => [l.name, l.seconds / 60]))
  // Every entity seen in the 90 days is ranked, not only the ones on this page, so a page that shows one
  // project can't take a slot from a busier project it doesn't show. Busiest first, so newcomers take
  // free slots by time, not by the order they were listed in.
  const ent = (names: string[], m: Map<string, number>) => [...new Set([...m.keys(), ...names])]
    .map(key => ({ key, minutes90d: m.get(key) ?? 0 }))
    .sort((a, b) => b.minutes90d - a.minutes90d || a.key.localeCompare(b.key))
  const pick = (all: Record<string, number | null>, names: string[]) => Object.fromEntries(names.map(n => [n, all[n] ?? null]))
  return {
    projects: pick(await colorsFor(db, 'projects', ent(projects, projMin)), projects),
    languages: pick(await colorsFor(db, 'languages', ent(languages, langMin)), languages),
  }
}

export async function buildCodingOverview(db: Db, from: string, to: string, prevFrom: string, prevTo: string, today: string): Promise<CodingOverview> {
  const dates = datesBetween(from, to)
  const prevDates = datesBetween(prevFrom, prevTo)
  const [summaries, spans, prevSummaries, prevSpans] = await Promise.all([
    readDaySummaries(db, from, to), codingSpans(db, from, to), readDaySummaries(db, prevFrom, prevTo), codingSpans(db, prevFrom, prevTo),
  ])

  const byDay = projectSecondsByDay(dates, summaries, spans)
  const totals = dayTotals(dates, summaries, byDay)
  const prevTotals = dayTotals(prevDates, prevSummaries, projectSecondsByDay(prevDates, prevSummaries, prevSpans))
  const totalSec = [...totals.values()].reduce((a, b) => a + b, 0)

  let mostActive: CodingOverview['mostActive'] = null
  for (const [date, seconds] of totals) if (seconds > 0 && (!mostActive || seconds > mostActive.seconds)) mostActive = { date, seconds }

  // Per project: time from the days above, AI figures from that project's duration events.
  const cards = new Map<string, CodingProjectCard & { ai: AiTotals[] }>()
  const card = (name: string) => {
    const c = cards.get(name) ?? { name, seconds: 0, aiPct: 0, aiChanges: 0, humanChanges: 0, prompts: 0, sessions: 0, tokens: 0, cost: 0, ai: [] }
    cards.set(name, c)
    return c
  }
  for (const day of byDay.values()) for (const [p, s] of Object.entries(day)) card(p).seconds += s
  for (const s of spans) card(s.project).ai.push(s.ai)
  const projects = [...cards.values()].map(({ ai, ...c }) => {
    const t = addAi(ai)
    const aiChanges = t.aiAdd + t.aiDel
    const humanChanges = t.humanAdd + t.humanDel
    return {
      ...c,
      aiPct: aiChanges + humanChanges ? Math.round((aiChanges / (aiChanges + humanChanges)) * 1000) / 10 : 0,
      aiChanges, humanChanges, prompts: t.prompts, sessions: t.sessions, tokens: t.inTokens + t.outTokens,
      cost: Math.round(t.cost * 10_000) / 10_000,
    }
  }).sort((a, b) => b.seconds - a.seconds || a.name.localeCompare(b.name))

  const ai = addAi(summaries.map(s => s.ai))
  const languages = sumNamed(summaries.map(s => s.languages))

  return {
    totalSec,
    prevTotalSec: [...prevTotals.values()].reduce((a, b) => a + b, 0),
    todaySec: totals.get(today) ?? 0,
    dailyAvgSec: dates.length ? totalSec / dates.length : 0,
    mostActive,
    ai: aiCard(ai),
    projectsByDay: dates.map(date => ({ date, seconds: byDay.get(date) ?? {} })),
    categories: sumNamed(summaries.map(s => s.categories)),
    editors: sumNamed(summaries.map(s => s.editors)),
    languages,
    os: sumNamed(summaries.map(s => s.os)),
    machines: sumNamed(summaries.map(s => s.machines)),
    models: ai.models,
    aiByDay: summaries.map(s => ({ date: s.date, aiAdd: s.ai.aiAdd, aiDel: s.ai.aiDel, humanAdd: s.ai.humanAdd, humanDel: s.ai.humanDel })),
    weekdays: weekdayAverages(totals),
    projects,
    colors: await codingColors(db, today, projects.map(p => p.name), languages.map(l => l.name)),
  }
}
