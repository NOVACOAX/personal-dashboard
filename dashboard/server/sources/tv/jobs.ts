import { and, eq, inArray } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { event } from '../../db/schema'
import { upsertEvents, type NewEvent } from '../../events/store'
import { HOME_TZ } from '../../lib/dates'
import { AdbError, adbShell } from '../../lib/adb'
import { defineJob } from '../../jobs/runner'
import { getSetting, setSetting } from '../../settings/store'
import { getTvSettings, TV_NAME, type TvStatus } from '../../settings/tv'
import { foregroundSpans, type TvSpan } from './usage'

type Shell = (address: string, cmd: string[]) => Promise<string>
type Device = { id: string; name: string; platform: string; osBuild: string | null }

const FIRST_LOOK_MS = 7 * 86_400_000
export const TV_DEVICE: Device = { id: 'tv', name: TV_NAME, platform: 'androidtv', osBuild: null }

const toEvent = (s: TvSpan): NewEvent => ({
  source: 'screentime', kind: 'app', externalId: `tv:${s.pkg}:${s.start.getTime()}`,
  startAt: s.start, endAt: s.end, device: TV_NAME,
  data: { bundleId: s.pkg, deviceId: 'tv', platform: 'androidtv', durationSec: Math.round((s.end.getTime() - s.start.getTime()) / 1000) },
})

/** The TV's home app, so time on it isn't counted (e.g. "com.example.tvhome/.MainActivity" → its package). */
async function homePackage(shell: Shell, address: string): Promise<string | null> {
  const out = await shell(address, ['cmd', 'package', 'resolve-activity', '--brief', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.HOME'])
  const last = out.trim().split('\n').pop() ?? ''
  return /^[\w.]+\//.test(last) ? last.split('/')[0]! : null
}

/**
 * A span already saved while it was open ran at least until that run. Read again after a power cut, it can
 * come out shorter (it then ends at the last event logged, often long before the cut): keep the longer end.
 */
async function neverShorter(db: Db, spans: TvSpan[]): Promise<TvSpan[]> {
  if (!spans.length) return spans
  const saved = await db.select({ id: event.externalId, end: event.endAt }).from(event)
    .where(and(eq(event.source, 'screentime'), inArray(event.externalId, spans.map(s => toEvent(s).externalId))))
  const ends = new Map(saved.map(r => [r.id, r.end]))
  return spans.map((s) => {
    const prev = ends.get(toEvent(s).externalId)
    return prev && prev > s.end ? { ...s, end: prev } : s
  })
}

async function listTvDevice(db: Db) {
  const devices = (await getSetting<Device[]>(db, 'screentime.devices')) ?? []
  if (!devices.some(d => d.id === TV_DEVICE.id)) await setSetting(db, 'screentime.devices', [...devices, TV_DEVICE])
}

/**
 * The TV's app usage over ADB, every 10 minutes (the TV is often off and keeps only 24 hours of events, so an
 * hourly try could miss the only window it is on): each foreground span becomes a screen-time app event (upserted by
 * package and start, so re-reading hours never duplicates). The cursor moves to the end of the last closed
 * span. The TV is often off: that's a skip with its reason, the cursor stays, and the next run catches up
 * (the TV keeps 24 hours of events).
 */
export function makeTvApps({ shell = (address: string, cmd: string[]) => adbShell(address, cmd) }: { shell?: Shell } = {}) {
  return defineJob({
    name: 'tv-apps',
    cron: '*/10 * * * *',
    runOnBoot: true,
    async run({ db, now }) {
      const { address } = await getTvSettings(db)
      const until = now()
      const status = (state: TvStatus['state']) => setSetting(db, 'tv.status', { state, at: until.toISOString() } satisfies TvStatus)
      let dump: string
      let home: string | null
      let tz: string
      try {
        tz = (await shell(address, ['getprop', 'persist.sys.timezone'])).trim() || HOME_TZ
        home = await homePackage(shell, address)
        dump = await shell(address, ['dumpsys', 'usagestats'])
      } catch (err) {
        if (!(err instanceof AdbError)) throw err
        await status(err.kind)
        return { skipped: `tv-${err.kind}` }
      }
      const cursor = await getSetting<string>(db, 'tv.appsCursor')
      const since = cursor ? new Date(cursor) : new Date(until.getTime() - FIRST_LOOK_MS)
      const spans = await neverShorter(db, foregroundSpans(dump, since, until, { home, tz }))
      if (spans.length) await upsertEvents(db, spans.map(toEvent))
      const closed = spans.filter(s => !s.open)
      if (closed.length) await setSetting(db, 'tv.appsCursor', closed[closed.length - 1]!.end.toISOString())
      await status('ok')
      await listTvDevice(db)
      return { spans: spans.length, saved: spans.length, open: spans.length - closed.length }
    },
  })
}

export const tvApps = makeTvApps()
