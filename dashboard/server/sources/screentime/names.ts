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
const PACE_MS = 3_000 // Apple allows about 20 lookups a minute

export function makeScreentimeAppNames({ maxPerRun = 15, sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms)) }: { maxPerRun?: number; sleep?: (ms: number) => Promise<void> } = {}) {
  return defineJob({
    name: 'screentime-app-names',
    cron: '25 * * * *',
    async run({ db, fetch, now }) {
      const names = (await getSetting<Record<string, string | null>>(db, 'screentime.appNames')) ?? {}
      const triedAt = (await getSetting<Record<string, string>>(db, 'screentime.lookupTriedAt')) ?? {}
      const art512 = (await getSetting<Record<string, string>>(db, 'screentime.appArt')) ?? {}
      const rows = await queryRows<{ id: string; ios: boolean }>(db, sql`
        select data->>'bundleId' as id, bool_or(data->>'platform' = 'ios') as ios
        from event where source = 'screentime' and data->>'bundleId' is not null group by 1`)
      const iphone = new Set(rows.filter(r => r.ios).map(r => r.id))
      const ids = rows.map(r => r.id)
      const due = ids.filter((id) => {
        // Named already: only an iPhone app still missing its App Store artwork is asked about again.
        if (typeof names[id] === 'string' && (art512[id] || !iphone.has(id))) return false
        const tried = triedAt[id] ? Date.parse(triedAt[id]) : 0
        return now().getTime() - tried >= WEEK
      }).slice(0, maxPerRun)

      let found = 0
      let failed = 0
      for (const [i, id] of due.entries()) {
        if (i > 0) await sleep(PACE_MS)
        try {
          const res = await jsonFetch<{ resultCount: number; results: { trackName?: string; artworkUrl512?: string }[] }>(
            `https://itunes.apple.com/lookup?bundleId=${encodeURIComponent(id)}`, { timeoutMs: 15_000 }, fetch)
          const name = res.results[0]?.trackName ?? null
          if (name) {
            names[id] = name
            const art = res.results[0]?.artworkUrl512
            if (art) art512[id] = art
            else triedAt[id] = now().toISOString() // named but no artwork: don't ask every hour
            found++
          } else {
            triedAt[id] = now().toISOString() // not in the App Store: ask again in a week
          }
        } catch {
          failed++ // network or rate limit: try again next run
        }
      }
      if (due.length) {
        await setSetting(db, 'screentime.appNames', names)
        await setSetting(db, 'screentime.lookupTriedAt', triedAt)
        await setSetting(db, 'screentime.appArt', art512)
      }
      return { looked: due.length, found, failed }
    },
  })
}

export const screentimeAppNames = makeScreentimeAppNames()
