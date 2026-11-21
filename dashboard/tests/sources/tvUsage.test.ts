import { readFileSync } from 'node:fs'
import { createTestDb } from '../helpers/db'
import { listEvents } from '../../server/events/store'
import { runJob } from '../../server/jobs/runner'
import { getSetting, setSetting } from '../../server/settings/store'
import { ingestScreentime } from '../../server/sources/screentime/ingest'
import { foregroundSpans } from '../../server/sources/tv/usage'
import { makeTvApps } from '../../server/sources/tv/jobs'
import { AdbError } from '../../server/lib/adb'

// Captured from Living Room TV (Android 14, clock in Africa/Nairobi) on 2026-11-21 at 13:34.
const DUMP = readFileSync('tests/fixtures/tv/usagestats.txt', 'utf8')
const eat = (hms: string) => new Date(`2026-11-21T${hms}+03:00`)
const SINCE = eat('00:00:00')
const UNTIL = eat('13:34:00')
const HOME = 'com.example.tvhome'
const short = (s: { pkg: string; start: Date; end: Date; open: boolean }) =>
  `${s.pkg} ${s.start.toTimeString().slice(0, 8)}–${s.end.toTimeString().slice(0, 8)}${s.open ? ' open' : ''}`

test('spans from the real TV: YouTube, Jellyfin, Settings, then Jellyfin still open', () => {
  expect(foregroundSpans(DUMP, SINCE, UNTIL, { home: HOME }).map(short)).toEqual([
    'com.google.android.youtube.tv 13:25:27–13:27:49',
    'org.jellyfin.androidtv 13:27:59–13:28:41',
    'com.android.tv.settings 13:28:41–13:29:52',
    'org.jellyfin.androidtv 13:29:52–13:34:00 open',
  ])
})

test('the launcher (the home app, FallbackHome) is left out', () => {
  const pkgs = foregroundSpans(DUMP, SINCE, UNTIL, { home: HOME }).map(s => s.pkg)
  expect(pkgs).not.toContain(HOME)
  expect(foregroundSpans(DUMP, SINCE, eat('13:24:44'), { home: HOME })).toEqual([]) // only FallbackHome so far
})

test('a span still open at `until` ends at `until`', () => {
  const [yt] = foregroundSpans(DUMP, SINCE, eat('13:26:00'), { home: HOME })
  expect(short(yt!)).toBe('com.google.android.youtube.tv 13:25:27–13:26:00 open')
})

test('spans that ended before `since` are left out', () => {
  expect(foregroundSpans(DUMP, eat('13:28:41'), UNTIL, { home: HOME }).map(s => s.pkg))
    .toEqual(['com.android.tv.settings', 'org.jellyfin.androidtv'])
})

const dumpWith = (lines: string[]) => `user=0 \n  Last 24 hour events (timeRange="x" )\n${lines.map(l => `    ${l} flags=0x0 `).join('\n')}\n  In-memory daily stats\n`

test('a power cut (no pause; DEVICE_SHUTDOWN logged at the next boot) ends the span at the last event seen, not at the boot', () => {
  const dump = dumpWith([
    'time="2026-11-21 20:00:00" type=ACTIVITY_RESUMED package=com.netflix.ninja class=X',
    'time="2026-11-21 20:40:00" type=NOTIFICATION_INTERRUPTION package=android',
    'time="2026-11-22 08:00:00" type=DEVICE_SHUTDOWN package=android',
    'time="2026-11-22 08:00:00" type=DEVICE_STARTUP package=android',
  ])
  expect(foregroundSpans(dump, SINCE, new Date('2026-11-22T09:00:00+03:00')).map(short)).toEqual(['com.netflix.ninja 20:00:00–20:40:00'])
})

test('the screen going off closes the span', () => {
  const dump = dumpWith([
    'time="2026-11-21 20:00:00" type=ACTIVITY_RESUMED package=com.netflix.ninja class=X',
    'time="2026-11-21 21:00:00" type=SCREEN_NON_INTERACTIVE package=android',
  ])
  expect(foregroundSpans(dump, SINCE, new Date('2026-11-21T22:00:00+03:00')).map(short)).toEqual(['com.netflix.ninja 20:00:00–21:00:00'])
})

const tvShell = (dump = DUMP) => async (_addr: string, cmd: string[]) => {
  if (cmd[0] === 'getprop') return 'Africa/Nairobi\n'
  if (cmd[0] === 'cmd') return 'priority=0 preferredOrder=0 match=0x108000 specificIndex=-1 isDefault=true\ncom.example.tvhome/.MainActivity\n'
  return dump
}

test('the job saves each span as a screen-time app on the TV; re-reading the same hours changes nothing', async () => {
  const db = await createTestDb()
  const job = makeTvApps({ shell: tvShell() })
  const res = await runJob(db, job, { now: () => UNTIL })
  expect(res.stats).toEqual({ spans: 4, saved: 4, open: 1 })
  const day = { from: eat('00:00:00'), to: eat('23:59:59') }
  const events = await listEvents(db, day)
  expect(events.map(e => e.externalId)).toEqual([
    `tv:com.google.android.youtube.tv:${eat('13:25:27').getTime()}`,
    `tv:org.jellyfin.androidtv:${eat('13:27:59').getTime()}`,
    `tv:com.android.tv.settings:${eat('13:28:41').getTime()}`,
    `tv:org.jellyfin.androidtv:${eat('13:29:52').getTime()}`,
  ])
  expect(events[0]).toMatchObject({ source: 'screentime', kind: 'app', data: { bundleId: 'com.google.android.youtube.tv', deviceId: 'tv', platform: 'androidtv', durationSec: 142 } })
  // The cursor sits at the end of the last closed span; the open one is read again next time.
  expect(await getSetting(db, 'tv.appsCursor')).toBe(eat('13:29:52').toISOString())
  expect(await getSetting(db, 'tv.status')).toEqual({ state: 'ok', at: UNTIL.toISOString() })

  await runJob(db, job, { now: () => UNTIL })
  await runJob(db, job, { now: () => eat('13:40:00') })
  const again = await listEvents(db, day)
  expect(again).toHaveLength(4)
  expect(again[3]!.endAt).toEqual(eat('13:40:00')) // the open span grew
})

test('the TV is listed among the screen-time devices once, and an upload from the Mac keeps it', async () => {
  const db = await createTestDb()
  await setSetting(db, 'screentime.devices', [{ id: 'MAC', name: 'Mac', platform: 'macos', osBuild: null }])
  const job = makeTvApps({ shell: tvShell() })
  await runJob(db, job, { now: () => UNTIL })
  await runJob(db, job, { now: () => UNTIL })
  const tvOnly = (await getSetting<{ id: string }[]>(db, 'screentime.devices'))!.filter(d => d.id === 'tv')
  expect(tvOnly).toEqual([{ id: 'tv', name: "Living Room TV", platform: 'androidtv', osBuild: null }])
  const T = Date.parse('2026-11-21T08:00:00Z') / 1000
  await ingestScreentime(db, { helperVersion: '1', sentAt: T, names: {}, devices: [{ id: 'MAC', name: 'Mac', platform: 'macos', osBuild: 'x', source: 'k', sessions: [{ bundleId: 'a', start: T, end: T + 5 }] }] })
  expect((await getSetting<{ id: string }[]>(db, 'screentime.devices'))!.map(d => d.id)).toEqual(['MAC', 'tv'])
})

describe('an off or unauthorised TV', () => {
  const failing = (kind: 'unreachable' | 'unauthorized') => async () => { throw new AdbError(kind, `adb: ${kind}`) }

  test('is skipped with its reason, the status says why, the cursor stays; a later run saves the gap once', async () => {
    const db = await createTestDb()
    const cursor = eat('12:00:00').toISOString()
    await setSetting(db, 'tv.appsCursor', cursor)

    const off = await runJob(db, makeTvApps({ shell: failing('unreachable') }), { now: () => eat('13:00:00') })
    expect(off).toMatchObject({ ok: true, stats: { skipped: 'tv-unreachable' } })
    expect(await getSetting(db, 'tv.status')).toEqual({ state: 'unreachable', at: eat('13:00:00').toISOString() })
    const locked = await runJob(db, makeTvApps({ shell: failing('unauthorized') }), { now: () => eat('13:17:00') })
    expect(locked.stats).toEqual({ skipped: 'tv-unauthorized' })
    expect(await getSetting(db, 'tv.status')).toEqual({ state: 'unauthorized', at: eat('13:17:00').toISOString() })
    expect(await getSetting(db, 'tv.appsCursor')).toBe(cursor)

    const back = makeTvApps({ shell: tvShell() })
    await runJob(db, back, { now: () => UNTIL })
    await runJob(db, back, { now: () => UNTIL })
    const events = await listEvents(db, { from: eat('00:00:00'), to: eat('23:59:59') })
    expect(events.map(e => e.data.bundleId)).toEqual(['com.google.android.youtube.tv', 'org.jellyfin.androidtv', 'com.android.tv.settings', 'org.jellyfin.androidtv'])
    expect(await getSetting(db, 'tv.status')).toMatchObject({ state: 'ok' })
  })

  test('adb missing from the image is a skip too, never a failed run', async () => {
    const db = await createTestDb()
    expect((await runJob(db, makeTvApps({ shell: async () => { throw new AdbError('missing', 'no adb') } }))).stats).toEqual({ skipped: 'tv-missing' })
  })
})

test('the TV is tried every 10 minutes: it is often off, and it keeps only 24 hours of events', () => {
  expect(makeTvApps().cron).toBe('*/10 * * * *')
})

test('a span seen open at 21:17 and then cut by a power cut keeps at least 21:17', async () => {
  const db = await createTestDb()
  const evening = dumpWith([
    'time="2026-11-21 20:00:00" type=ACTIVITY_RESUMED package=com.netflix.ninja class=X',
    'time="2026-11-21 20:40:00" type=NOTIFICATION_INTERRUPTION package=android',
  ])
  const nextBoot = dumpWith([
    'time="2026-11-21 20:00:00" type=ACTIVITY_RESUMED package=com.netflix.ninja class=X',
    'time="2026-11-21 20:40:00" type=NOTIFICATION_INTERRUPTION package=android',
    'time="2026-11-22 08:00:00" type=DEVICE_SHUTDOWN package=android',
    'time="2026-11-22 08:00:00" type=DEVICE_STARTUP package=android',
  ])
  await runJob(db, makeTvApps({ shell: tvShell(evening) }), { now: () => eat('21:17:00') })
  await runJob(db, makeTvApps({ shell: tvShell(nextBoot) }), { now: () => new Date('2026-11-22T08:10:00+03:00') })
  const [netflix] = await listEvents(db, { from: eat('00:00:00'), to: new Date('2026-11-23T00:00:00+03:00') })
  expect(netflix).toMatchObject({ startAt: eat('20:00:00'), endAt: eat('21:17:00'), data: { durationSec: 77 * 60 } })
})
