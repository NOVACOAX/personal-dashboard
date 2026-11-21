import { and, eq, gte, lt, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { event } from '../../db/schema'
import { addDays, localDate, startOfLocalDay } from '../../lib/dates'
import { defineJob } from '../../jobs/runner'
import { getSetting, setSetting } from '../../settings/store'
import { putSnapshot } from '../../snapshots/store'
import { WakaTimeError, wakatimeClient } from './client'
import { CODING_FIRST_DAY } from '../../../shared/ranges'

// Review fields: none in the API (probed 2026-11-19: stats/last_7_days, summaries, durations?slice_by=language
// and summaries?project= carry no human_review / review_sessions / follow_up field), so the Coding page says
// "Not available from WakaTime" for Human review and Human follow-up.

/** Days before this were never saved by the dashboard; extras never go further back. */
export const FIRST_SAVED_DAY = CODING_FIRST_DAY
const MAX_CALLS = 40

/** Projects with coding events on each local day in [from, to], both included. */
async function activeProjects(db: Db, from: string, to: string): Promise<Map<string, Set<string>>> {
  const rows = await db.select({ at: event.startAt, project: sql<string | null>`${event.data}->>'project'` }).from(event)
    .where(and(eq(event.source, 'wakatime'), eq(event.kind, 'coding'),
      gte(event.startAt, startOfLocalDay(from)), lt(event.startAt, startOfLocalDay(addDays(to, 1)))))
  const out = new Map<string, Set<string>>()
  for (const r of rows) {
    if (!r.project) continue
    const d = localDate(r.at)
    const set = out.get(d) ?? new Set<string>()
    set.add(r.project)
    out.set(d, set)
  }
  return out
}

/**
 * Language-sliced durations and per-project summaries (files and branches), which the Coding pages need
 * and the hourly `wakatime-recent` job does not fetch. Each run refreshes today and yesterday, then
 * backfills older active days newest first, at most 40 API calls a run, down to FIRST_SAVED_DAY. Days
 * without coding events cost nothing. A missing or rejected token skips the run without failing it.
 */
export const wakatimeExtras = defineJob({
  name: 'wakatime-extras',
  cron: '25 * * * *',
  async run({ db, fetch, now }) {
    const key = await getSetting<string>(db, 'wakatime.apiKey')
    if (!key) return { skipped: 'no-api-key' }
    const client = wakatimeClient(key, fetch)

    let calls = 0
    let days = 0
    let projects = 0
    const fetchDay = async (date: string, active: Set<string>) => {
      calls++
      await putSnapshot(db, { source: 'wakatime', kind: 'durations-language', takenOn: date, data: await client.durationsByLanguage(date) })
      for (const project of [...active].sort()) {
        calls++
        const res = await client.projectSummaries(project, date, date)
        const day = res.data.find(d => d.range.date === date) ?? res.data[0]
        if (day) await putSnapshot(db, { source: 'wakatime', kind: `project:${project}`, takenOn: date, data: day })
        projects++
      }
      days++
    }

    try {
      const today = localDate(now())
      const yesterday = addDays(today, -1)
      const recent = await activeProjects(db, yesterday, today)
      for (const date of [today, yesterday]) {
        const active = recent.get(date)
        if (active) await fetchDay(date, active)
      }

      const oldest = await getSetting<string>(db, 'wakatime.extras.oldest')
      const start = oldest ? addDays(oldest, -1) : addDays(yesterday, -1)
      if (start >= FIRST_SAVED_DAY) {
        const older = await activeProjects(db, FIRST_SAVED_DAY, start)
        for (const date of [...older.keys()].sort().reverse()) {
          const active = older.get(date)!
          if (calls + 1 + active.size > MAX_CALLS) break
          await fetchDay(date, active)
          await setSetting(db, 'wakatime.extras.oldest', date)
        }
      }
    } catch (err) {
      if (err instanceof WakaTimeError && (err.status === 401 || err.status === 403)) return { skipped: 'token-rejected' }
      throw err
    }
    return { calls, days, projects }
  },
})
