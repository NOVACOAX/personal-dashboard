import { and, eq, gte, lte } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { snapshot } from '../../db/schema'
import type { AiModel, AiTotals, DaySummary, Named } from '../../../shared/types/coding'

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

export const sumCosts = (v: unknown): number => (typeof v === 'number' ? num(v) : Object.values(obj(v)).reduce<number>((n, x) => n + num(x), 0))

function named(v: unknown): Named[] {
  return arr(v).flatMap((x) => {
    const o = obj(x)
    return typeof o.name === 'string' ? [{ name: o.name, seconds: num(o.total_seconds) }] : []
  })
}

/** WakaTime's `ai_*` fields (on a summary's grand_total, a duration or a file), missing ones as 0. */
export function aiTotalsOf(g: Record<string, unknown>): AiTotals {
  const models: AiModel[] = arr(g.ai_model_breakdown).flatMap((x) => {
    const m = obj(x)
    return typeof m.name === 'string'
      ? [{ name: m.name, lines: num(m.lines), inTokens: num(m.input_tokens), outTokens: num(m.output_tokens), cost: num(m.cost) }]
      : []
  })
  return {
    aiAdd: num(g.ai_additions), aiDel: num(g.ai_deletions), humanAdd: num(g.human_additions), humanDel: num(g.human_deletions),
    inTokens: num(g.ai_input_tokens), outTokens: num(g.ai_output_tokens), cachedTokens: num(g.ai_cached_input_tokens),
    cost: sumCosts(g.ai_model_costs), sessions: num(g.ai_sessions), prompts: num(g.ai_prompt_events_total), models,
  }
}

export function parseDaySummary(date: string, data: unknown): DaySummary {
  const d = obj(data)
  const g = obj(d.grand_total)
  return {
    date,
    seconds: num(g.total_seconds),
    languages: named(d.languages),
    editors: named(d.editors),
    os: named(d.operating_systems),
    machines: named(d.machines),
    categories: named(d.categories),
    projects: named(d.projects),
    ai: aiTotalsOf(g),
  }
}

/** The saved WakaTime day summaries from `from` to `to` (both included), oldest first. */
export async function readDaySummaries(db: Db, from: string, to: string): Promise<DaySummary[]> {
  const rows = await db.select({ takenOn: snapshot.takenOn, data: snapshot.data }).from(snapshot)
    .where(and(eq(snapshot.source, 'wakatime'), eq(snapshot.kind, 'summary'), gte(snapshot.takenOn, from), lte(snapshot.takenOn, to)))
    .orderBy(snapshot.takenOn)
  return rows.map(r => parseDaySummary(r.takenOn, r.data))
}

/** Adds lists of named seconds, biggest first. */
export function sumNamed(lists: Named[][]): Named[] {
  const m = new Map<string, number>()
  for (const l of lists) for (const x of l) m.set(x.name, (m.get(x.name) ?? 0) + x.seconds)
  return [...m.entries()].map(([name, seconds]) => ({ name, seconds })).sort((a, b) => b.seconds - a.seconds || a.name.localeCompare(b.name))
}

/** Adds model rows by name, most lines (then cost) first. */
export function sumModels(lists: AiModel[][]): AiModel[] {
  const m = new Map<string, AiModel>()
  for (const l of lists) {
    for (const x of l) {
      const cur = m.get(x.name) ?? { name: x.name, lines: 0, inTokens: 0, outTokens: 0, cost: 0 }
      cur.lines += x.lines
      cur.inTokens += x.inTokens
      cur.outTokens += x.outTokens
      cur.cost += x.cost
      m.set(x.name, cur)
    }
  }
  return [...m.values()].sort((a, b) => b.lines - a.lines || b.cost - a.cost || a.name.localeCompare(b.name))
}
