import type { Db } from '../../db/client'
import { replaceWindow } from '../../events/store'
import { addDays, localDate } from '../../lib/dates'
import { defineJob } from '../../jobs/runner'
import { getSetting, setSetting } from '../../settings/store'
import { putSnapshot } from '../../snapshots/store'
import { WakaTimeError, wakatimeClient } from './client'
import { durationsToEvents } from './toEvents'

const MAX_DAYS = 365
const EMPTY_STOP = 14

/** Store a day's durations as events, removing ones WakaTime no longer reports (it re-merges durations). */
async function replaceDay(db: Db, date: string, events: ReturnType<typeof durationsToEvents>) {
  // A day's durations can start up to a day either side of the local date in UTC terms.
  const from = new Date(`${addDays(date, -1)}T00:00:00Z`)
  const to = new Date(`${addDays(date, 2)}T00:00:00Z`)
  const r = await replaceWindow(db, 'wakatime', ['coding'], from, to, events, { prefix: `${date}:` })
  return { inserted: r.upserted, updated: 0 }
}

async function clientFor(db: Db, fetchFn: typeof fetch) {
  const key = await getSetting<string>(db, 'wakatime.apiKey')
  return key ? wakatimeClient(key, fetchFn) : null
}

export const wakatimeRecent = defineJob({
  name: 'wakatime-recent',
  // Every 5 minutes, so Today's Coding row keeps up (two small WakaTime calls; nothing on the home server).
  cron: '*/5 * * * *',
  async run({ db, fetch, now }) {
    const client = await clientFor(db, fetch)
    if (!client) return { skipped: 'no-api-key' }
    const today = localDate(now())
    const yesterday = addDays(today, -1)
    const sums = await client.summaries(yesterday, today)
    for (const day of sums.data) {
      await putSnapshot(db, { source: 'wakatime', kind: 'summary', takenOn: day.range.date, data: day })
    }
    let events = 0
    for (const date of [yesterday, today]) {
      const durs = await client.durations(date)
      await putSnapshot(db, { source: 'wakatime', kind: 'durations', takenOn: date, data: durs })
      const r = await replaceDay(db, date, durationsToEvents(date, durs.data))
      events += r.inserted + r.updated
    }
    return { days: 2, events }
  },
})

export const wakatimeBackfill = defineJob({
  name: 'wakatime-backfill',
  cron: '30 4 * * *',
  runOnBoot: true,
  async run({ db, fetch, now }) {
    if (await getSetting<boolean>(db, 'wakatime.backfill.done')) return { skipped: 'already-done' }
    const client = await clientFor(db, fetch)
    if (!client) return { skipped: 'no-api-key' }

    const yesterday = addDays(localDate(now()), -1)
    const limit = addDays(yesterday, -(MAX_DAYS - 1))
    const oldest = await getSetting<string>(db, 'wakatime.backfill.oldest')
    let date = oldest ? addDays(oldest, -1) : yesterday
    let days = 0
    let empty = 0
    let events = 0
    let stoppedBecause = 'max-days'

    while (date >= limit) {
      let durs
      try {
        durs = await client.durations(date)
      } catch (err) {
        if (err instanceof WakaTimeError && (err.status === 402 || err.status === 403)) {
          stoppedBecause = 'plan-limit'
          break
        }
        throw err
      }
      days++
      if (durs.data.length === 0) {
        empty++
      } else {
        empty = 0
        await putSnapshot(db, { source: 'wakatime', kind: 'durations', takenOn: date, data: durs })
        const r = await replaceDay(db, date, durationsToEvents(date, durs.data))
        events += r.inserted + r.updated
        try {
          const sums = await client.summaries(date, date)
          for (const day of sums.data) {
            await putSnapshot(db, { source: 'wakatime', kind: 'summary', takenOn: day.range.date, data: day })
          }
        } catch (err) {
          if (!(err instanceof WakaTimeError)) throw err
        }
      }
      await setSetting(db, 'wakatime.backfill.oldest', date)
      if (empty >= EMPTY_STOP) {
        stoppedBecause = 'empty'
        break
      }
      date = addDays(date, -1)
    }
    await setSetting(db, 'wakatime.backfill.done', true)
    return { days, events, stoppedBecause }
  },
})
