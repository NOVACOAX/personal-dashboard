import { and, eq, gte, lte } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { snapshot } from '../../db/schema'
import { codingColors, addAi, aiCard } from './overview'
import { codingSpans } from './events'
import { datesBetween } from './range'
import { sumNamed } from './summaries'
import type { CodingProject, Named } from '../../../shared/types/coding'

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') as Record<string, unknown>[] : [])
const named = (v: unknown, type?: string): Named[] => list(v)
  .filter(x => typeof x.name === 'string' && (!type || x.type === undefined || x.type === type))
  .map(x => ({ name: x.name as string, seconds: num(x.total_seconds) }))

/** The `:name` route parameter as sent (still URL-encoded), decoded exactly once; null when malformed. */
export function projectNameParam(raw: string): string | null {
  try {
    const name = decodeURIComponent(raw)
    return name.trim() ? name : null
  } catch {
    return null
  }
}

/**
 * One project over `from`..`to`: time per day from its duration events (the saved per-project summary's
 * total on days without events), AI figures from those events, and categories, languages, editors, files
 * and branches from the `project:<name>` snapshots. Null when the project has neither in the range.
 */
export async function buildCodingProject(db: Db, name: string, from: string, to: string): Promise<CodingProject | null> {
  const [allSpans, snaps] = await Promise.all([
    codingSpans(db, from, to),
    db.select({ takenOn: snapshot.takenOn, data: snapshot.data }).from(snapshot)
      .where(and(eq(snapshot.source, 'wakatime'), eq(snapshot.kind, `project:${name}`), gte(snapshot.takenOn, from), lte(snapshot.takenOn, to))),
  ])
  const spans = allSpans.filter(s => s.project === name)
  if (!spans.length && !snaps.length) return null

  const days = snaps.map(s => ({ date: s.takenOn, d: s.data as Record<string, unknown> }))
  const perDayEvents = new Map<string, number>()
  for (const s of spans) perDayEvents.set(s.date, (perDayEvents.get(s.date) ?? 0) + s.seconds)
  const perDaySnap = new Map(days.map(x => [x.date, num((x.d.grand_total as Record<string, unknown> | undefined)?.total_seconds)]))
  const perDay = datesBetween(from, to).map(date => ({ date, seconds: perDayEvents.get(date) ?? perDaySnap.get(date) ?? 0 }))

  const files = sumNamed(days.map(x => named(x.d.entities, 'file'))).map(f => ({ path: f.name, seconds: f.seconds }))
  const colors = await codingColors(db, to, [name], [])
  return {
    name,
    totalSec: perDay.reduce((n, d) => n + d.seconds, 0),
    ai: aiCard(addAi(spans.map(s => s.ai))),
    perDay,
    categories: sumNamed(days.map(x => named(x.d.categories))),
    languages: sumNamed(days.map(x => named(x.d.languages))),
    editors: sumNamed(days.map(x => named(x.d.editors))),
    files,
    branches: sumNamed(days.map(x => named(x.d.branches))),
    filesSaved: days.length > 0,
    slot: colors.projects[name] ?? null,
  }
}
