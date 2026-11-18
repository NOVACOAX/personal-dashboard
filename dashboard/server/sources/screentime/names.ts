import { sql } from 'drizzle-orm'
import { jsonFetch } from '../../lib/http'
import { queryRows } from '../../lib/sql'
import { defineJob } from '../../jobs/runner'
import { getSetting, setSetting } from '../../settings/store'

const WEEK = 7 * 86_400_000

/**
 * Readable names for iPhone apps: Apple's public App Store lookup, once per bundle id, cached in
 * setting `screentime.appNames` (null = not found; retried after a week). Only the bundle id is sent.
 * Mac app names arrive with the helper's upload instead.
 */
export function makeScreentimeAppNames({ maxPerRun = 50 } = {}) {
  return defineJob({
    name: 'screentime-app-names',
    cron: '25 * * * *',
    async run({ db, fetch, now }) {
      const names = (await getSetting<Record<string, string | null>>(db, 'screentime.appNames')) ?? {}
      const triedAt = (await getSetting<Record<string, string>>(db, 'screentime.lookupTriedAt')) ?? {}
      const ids = (await queryRows<{ id: string }>(db, sql`
        select distinct data->>'bundleId' as id from event where source = 'screentime' and data->>'bundleId' is not null`)).map(r => r.id)
      const due = ids.filter((id) => {
        if (typeof names[id] === 'string') return false
        const tried = triedAt[id] ? Date.parse(triedAt[id]) : 0
        return now().getTime() - tried >= WEEK
      }).slice(0, maxPerRun)

      let found = 0
      for (const id of due) {
        const res = await jsonFetch<{ resultCount: number; results: { trackName?: string }[] }>(
          `https://itunes.apple.com/lookup?bundleId=${encodeURIComponent(id)}`, { timeoutMs: 15_000 }, fetch)
        const name = res.results[0]?.trackName ?? null
        names[id] = name
        triedAt[id] = now().toISOString()
        if (name) found++
      }
      if (due.length) {
        await setSetting(db, 'screentime.appNames', names)
        await setSetting(db, 'screentime.lookupTriedAt', triedAt)
      }
      return { looked: due.length, found }
    },
  })
}

export const screentimeAppNames = makeScreentimeAppNames()
