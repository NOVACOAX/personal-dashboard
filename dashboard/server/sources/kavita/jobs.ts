import type { Db } from '../../db/client'
import { upsertEvents } from '../../events/store'
import { addDays, localDate } from '../../lib/dates'
import { NOT_CONFIGURED, getSourceConfig } from '../../lib/sourceConfig'
import { defineJob } from '../../jobs/runner'
import { getSetting, setSetting } from '../../settings/store'
import { type KavitaConfig, kavitaClient } from './client'
import { historyToEvents } from './map'

const WINDOW_DAYS = 30
const BACKFILL_WINDOWS = 13 // ~1 year
/**
 * `.v2`: the first backfill asked Kavita without naming any library, which returns no sessions at all, so it is
 * run once more now that it names them.
 */
const BACKFILL_DONE = 'kavita.backfillDone.v2'

async function clientFor(db: Db, fetchFn: typeof fetch) {
  const cfg = await getSourceConfig<KavitaConfig>(db, 'kavita')
  return cfg?.apiKey ? kavitaClient(cfg, fetchFn) : null
}

export const kavitaReading = defineJob({
  name: 'kavita-reading',
  cron: '* * * * *',
  async run({ db, fetch, now }) {
    const client = await clientFor(db, fetch)
    if (!client) return NOT_CONFIGURED
    const today = localDate(now())
    const events = historyToEvents(await client.readingHistoryAll(addDays(today, -3), addDays(today, 1)))
    await upsertEvents(db, events)
    return { saved: events.length }
  },
})

export const kavitaBackfill = defineJob({
  name: 'kavita-backfill',
  cron: '20 4 * * *',
  runOnBoot: true,
  async run({ db, fetch, now }) {
    if (await getSetting<boolean>(db, BACKFILL_DONE)) return { skipped: 'already-done' }
    const client = await clientFor(db, fetch)
    if (!client) return NOT_CONFIGURED
    let end = localDate(now())
    let saved = 0
    for (let w = 0; w < BACKFILL_WINDOWS; w++) {
      const start = addDays(end, -WINDOW_DAYS)
      const events = historyToEvents(await client.readingHistoryAll(start, end))
      await upsertEvents(db, events)
      saved += events.length
      end = start
    }
    await setSetting(db, BACKFILL_DONE, true)
    return { windows: BACKFILL_WINDOWS, saved }
  },
})
