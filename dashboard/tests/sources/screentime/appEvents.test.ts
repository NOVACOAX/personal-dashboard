import { beforeEach, describe, expect, it } from 'vitest'
import { createTestDb } from '../../helpers/db'
import type { Db } from '../../../server/db/client'
import { listEvents } from '../../../server/events/store'
import { setSetting } from '../../../server/settings/store'
import { ingestAppEvent, lastShortcutSession } from '../../../server/sources/screentime/appEvents'
import { ingestScreentime } from '../../../server/sources/screentime/ingest'
import { laneOf } from '../../../server/insights/lanes'
import { buildToday } from '../../../server/insights/today'
import { buildScreenSummary } from '../../../server/insights/screentime'
import { ensureBuiltins, listHabits } from '../../../server/habits/store'
import { dayValues } from '../../../server/habits/values'

const D = '2026-11-24'
const at = (hm: string, date = D) => `${date}T${hm}+03:00`
const sec = (hm: string, date = D) => Date.parse(at(hm, date)) / 1000
const PHONE = 'hearth-ios-1'
let n = 0
const ev = (event: 'opened' | 'closed', when: string, more: Record<string, unknown> = {}) =>
  ({ clientId: `c${++n}`, deviceId: PHONE, appName: 'Instagram', event, at: at(when), utcOffsetMin: 180, ...more })
const all = (db: Db) => listEvents(db, { from: new Date(at('00:00', '2026-11-23')), to: new Date(at('00:00', '2026-11-26')) })
const shortcutRows = async (db: Db) => (await all(db)).filter(e => (e.data as { via?: string }).via === 'shortcuts')

let db: Db
beforeEach(async () => { db = await createTestDb(); n = 0 })

describe('POST /api/ingest/app-event', () => {
  it('opened then closed stores one provisional iPhone session', async () => {
    const opened = ev('opened', '10:00:00')
    expect(await ingestAppEvent(db, opened)).toEqual({ ok: true })
    const r = await ingestAppEvent(db, ev('closed', '10:03:20'))
    expect(r.session).toEqual({ start: new Date(at('10:00:00')).toISOString(), end: new Date(at('10:03:20')).toISOString() })
    const rows = await shortcutRows(db)
    expect(rows).toHaveLength(1)
    const [e] = rows
    expect(e!.provisional).toBe(true)
    expect(e!.externalId).toBe(`shortcut:${opened.clientId}`)
    expect(e!.device).toBe('iPhone')
    expect(e!.utcOffsetMin).toBe(180)
    expect(e!.data).toMatchObject({ platform: 'ios', bundleId: 'com.burbn.instagram', durationSec: 200, via: 'shortcuts', deviceId: PHONE })
    expect(laneOf(e!)).toBe('iphone')
  })

  it('an opened with no close is cut at 30 minutes', async () => {
    await ingestAppEvent(db, ev('opened', '10:00:00'))
    // The phone locked and "closed" never fired; the next thing heard from the phone is two hours later.
    await ingestAppEvent(db, ev('opened', '12:00:00', { appName: 'TikTok' }))
    await ingestAppEvent(db, ev('closed', '12:05:00', { appName: 'TikTok' }))
    const rows = (await shortcutRows(db)).sort((a, b) => +a.startAt - +b.startAt)
    expect(rows.map(r => [(r.data as { bundleId: string }).bundleId, (r.data as { durationSec: number }).durationSec])).toEqual([
      ['com.burbn.instagram', 1800],
      ['com.zhiliaoapp.musically', 300],
    ])
    expect(rows[0]!.endAt!.toISOString()).toBe(new Date(at('10:30:00')).toISOString())
  })

  it('a close that comes more than 30 minutes later is cut at 30 minutes too', async () => {
    await ingestAppEvent(db, ev('opened', '23:50:00', { at: at('23:50:00', '2026-11-23') }))
    await ingestAppEvent(db, ev('closed', '09:00:00'))
    const [e] = await shortcutRows(db)
    expect((e!.data as { durationSec: number }).durationSec).toBe(1800)
  })

  it('opening another app closes the first at that moment', async () => {
    await ingestAppEvent(db, ev('opened', '10:00:00'))
    await ingestAppEvent(db, ev('opened', '10:04:00', { appName: 'reddit' }))
    await ingestAppEvent(db, ev('closed', '10:06:00', { appName: 'Reddit' }))
    const rows = (await shortcutRows(db)).sort((a, b) => +a.startAt - +b.startAt)
    expect(rows.map(r => [(r.data as { bundleId: string }).bundleId, (r.data as { durationSec: number }).durationSec])).toEqual([
      ['com.burbn.instagram', 240],
      ['com.reddit.Reddit', 120],
    ])
  })

  it('a replayed event changes nothing', async () => {
    const opened = ev('opened', '10:00:00')
    const closed = ev('closed', '10:02:00')
    await ingestAppEvent(db, opened)
    await ingestAppEvent(db, closed)
    // The outbox re-sends both (a lost answer): no second session, no app left open.
    await ingestAppEvent(db, opened)
    await ingestAppEvent(db, closed)
    await ingestAppEvent(db, ev('opened', '11:00:00', { appName: 'X' }))
    await ingestAppEvent(db, ev('closed', '11:01:00', { appName: 'X' }))
    const rows = await shortcutRows(db)
    expect(rows).toHaveLength(2)
  })

  it('a closed with nothing open is ignored, and so is a close for another app', async () => {
    expect(await ingestAppEvent(db, ev('closed', '10:00:00'))).toEqual({ ok: true })
    await ingestAppEvent(db, ev('opened', '10:01:00', { appName: 'YouTube' }))
    await ingestAppEvent(db, ev('closed', '10:02:00', { appName: 'Instagram' }))
    expect(await shortcutRows(db)).toHaveLength(0)
  })

  it('takes a bundle id as it is, and keeps an unknown app by its name', async () => {
    await setSetting(db, 'screentime.appNames', { 'com.example.feed': 'Feedly' })
    await ingestAppEvent(db, ev('opened', '10:00:00', { appName: undefined, bundleId: 'com.burbn.instagram' }))
    await ingestAppEvent(db, ev('opened', '10:01:00', { appName: 'feedly' }))
    await ingestAppEvent(db, ev('opened', '10:02:00', { appName: 'Mystery App' }))
    await ingestAppEvent(db, ev('closed', '10:03:00', { appName: 'Mystery App' }))
    const ids = (await shortcutRows(db)).sort((a, b) => +a.startAt - +b.startAt).map(r => (r.data as { bundleId: string }).bundleId)
    expect(ids).toEqual(['com.burbn.instagram', 'com.example.feed', 'shortcut:Mystery App'])
  })

  it('refuses an event with no app', async () => {
    await expect(ingestAppEvent(db, ev('opened', '10:00:00', { appName: undefined }))).rejects.toThrow()
  })
})

describe('order and overlap', () => {
  it('events that arrive late (queued while Tailscale was off) still make their session', async () => {
    const igOpen = ev('opened', '10:00:00')
    const igClose = ev('closed', '10:05:00')
    // TikTok, made later, gets through first; the Instagram pair arrives after it.
    await ingestAppEvent(db, ev('opened', '11:10:00', { appName: 'TikTok' }))
    await ingestAppEvent(db, igOpen)
    await ingestAppEvent(db, igClose)
    await ingestAppEvent(db, ev('closed', '11:12:00', { appName: 'TikTok' }))
    const rows = (await shortcutRows(db)).sort((a, b) => +a.startAt - +b.startAt)
    expect(rows.map(r => [(r.data as { bundleId: string }).bundleId, (r.data as { durationSec: number }).durationSec])).toEqual([
      ['com.burbn.instagram', 300],
      ['com.zhiliaoapp.musically', 120],
    ])
  })

  it('a late "closed" shortens a session that was cut at the next app', async () => {
    await ingestAppEvent(db, ev('opened', '10:00:00'))
    await ingestAppEvent(db, ev('opened', '10:20:00', { appName: 'TikTok' }))
    // Instagram's own close (10:03) arrives last: Instagram ran 3 minutes, not 20.
    await ingestAppEvent(db, ev('closed', '10:03:00'))
    const ig = (await shortcutRows(db)).find(r => (r.data as { bundleId: string }).bundleId === 'com.burbn.instagram')!
    expect((ig.data as { durationSec: number }).durationSec).toBe(180)
    expect(await shortcutRows(db)).toHaveLength(1)
  })

  it('two events at once (switching apps) are both kept', async () => {
    await ingestAppEvent(db, ev('opened', '10:00:00'))
    await Promise.all([
      ingestAppEvent(db, ev('closed', '10:04:00')),
      ingestAppEvent(db, ev('opened', '10:04:01', { appName: 'TikTok' })),
    ])
    await ingestAppEvent(db, ev('closed', '10:06:01', { appName: 'TikTok' }))
    const rows = (await shortcutRows(db)).sort((a, b) => +a.startAt - +b.startAt)
    expect(rows.map(r => (r.data as { durationSec: number }).durationSec)).toEqual([240, 120])
  })

  it('the same event sent twice at once is counted once', async () => {
    const open = ev('opened', '10:00:00')
    const close = ev('closed', '10:02:00')
    await ingestAppEvent(db, open)
    await Promise.all([ingestAppEvent(db, close), ingestAppEvent(db, close)])
    expect(await shortcutRows(db)).toHaveLength(1)
  })
})

describe('the Mac helper batch for the iPhone', () => {
  const mac = (sessions: { bundleId: string; start: number; end: number }[]) => ({
    helperVersion: '1.0.0', sentAt: sec('23:00'),
    devices: [{ id: '10CEE6DB-E903-47E4-BF71-7C93D7EE85FA', name: 'iPhone', platform: 'ios', osBuild: '24A', source: 'biome', sessions }],
  })

  it('the Mac helper batch replaces the shortcut sessions it covers and keeps the later ones', async () => {
    for (const [o, c] of [['09:00:00', '09:10:00'], ['13:00:00', '13:05:00'], ['20:00:00', '20:30:00']] as const) {
      await ingestAppEvent(db, ev('opened', o))
      await ingestAppEvent(db, ev('closed', c))
    }
    // Biome's exact numbers for the morning to mid-afternoon arrive a day later.
    await ingestScreentime(db, mac([
      { bundleId: 'com.burbn.instagram', start: sec('09:00:30'), end: sec('09:08:00') },
      { bundleId: 'com.burbn.instagram', start: sec('13:00:10'), end: sec('14:00:00') },
    ]))
    const left = await shortcutRows(db)
    expect(left.map(r => r.startAt.toISOString())).toEqual([new Date(at('20:00:00')).toISOString()])
    const s = await buildScreenSummary(db, D, D, 'iphone')
    // 7.5 + 59.8 Biome minutes, plus the 30 shortcut minutes after the batch's last session.
    expect(s.tiles.iphone.value).toBe(97.3)
  })

  it('a batch from a phone with no sessions leaves the shortcut sessions alone', async () => {
    await ingestAppEvent(db, ev('opened', '09:00:00'))
    await ingestAppEvent(db, ev('closed', '09:10:00'))
    await ingestScreentime(db, mac([]))
    expect(await shortcutRows(db)).toHaveLength(1)
  })

  it('an app still open when the batch covers it is dropped, so it never comes back as a 30-minute session', async () => {
    await ingestAppEvent(db, ev('opened', '09:00:00'))
    await ingestScreentime(db, mac([{ bundleId: 'com.burbn.instagram', start: sec('09:00:00'), end: sec('09:20:00') }]))
    await ingestAppEvent(db, ev('opened', '21:00:00', { appName: 'X' }))
    await ingestAppEvent(db, ev('closed', '21:01:00', { appName: 'X' }))
    expect((await shortcutRows(db)).map(r => (r.data as { bundleId: string }).bundleId)).toEqual(['com.atebits.Tweetie2'])
  })

  it('"iPhone synced to" follows the Mac batch only, not the live feed', async () => {
    await ingestScreentime(db, mac([{ bundleId: 'com.burbn.instagram', start: sec('09:00:00', '2026-11-22'), end: sec('09:20:00', '2026-11-22') }]))
    await ingestAppEvent(db, ev('opened', '10:00:00'))
    await ingestAppEvent(db, ev('closed', '10:05:00'))
    const s = await buildScreenSummary(db, D, D, 'all')
    expect(s.iphoneSyncedTo).toBe('2026-11-22')
  })
})

describe('shortcut sessions count like any iPhone session', () => {
  it('a shortcut Instagram session counts in today\'s doom minutes and the doom habit', async () => {
    await ensureBuiltins(db)
    const doom = (await listHabits(db)).find(h => h.key === 'doom')!
    await ingestAppEvent(db, ev('opened', '10:00:00'))
    await ingestAppEvent(db, ev('closed', '10:12:00'))
    const today = await buildToday(db, D, new Date(at('18:00:00')))
    expect(today.tiles.find(t => t.key === 'doom')!.minutes).toBe(12)
    expect((await dayValues(db, doom, D, D)).get(D)!.value).toBe(12)
  })

  it('lastShortcutSession gives the newest live session for the status route', async () => {
    expect(await lastShortcutSession(db)).toBeNull()
    await ingestAppEvent(db, ev('opened', '10:00:00'))
    await ingestAppEvent(db, ev('closed', '10:03:00'))
    expect(await lastShortcutSession(db)).toEqual({ app: 'Instagram', start: new Date(at('10:00:00')).toISOString(), end: new Date(at('10:03:00')).toISOString(), durationSec: 180 })
  })
})
