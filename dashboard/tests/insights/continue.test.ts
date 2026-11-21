import { createTestDb } from '../helpers/db'
import { fakeFetch } from '../helpers/fetch'
import type { Db } from '../../server/db/client'
import { type NewEvent, upsertEvents } from '../../server/events/store'
import { setSourceConfig } from '../../server/lib/sourceConfig'
import { setSetting } from '../../server/settings/store'
import { forgetExcluded } from '../../server/sources/jellyfin/excluded'
import { buildContinue, continueWatching } from '../../server/insights/watching'

const NOW = new Date('2026-11-21T18:00:00Z')
const TICKS = 10_000_000
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000)

type Resume = { Id: string; Name: string; Type: string; RunTimeTicks: number; SeriesName?: string; SeriesId?: string; ParentIndexNumber?: number; IndexNumber?: number; UserData: { PlaybackPositionTicks: number; Played?: boolean; LastPlayedDate?: string } }
const film = (id: string, name: string, posSec: number, runSec: number, lastDaysAgo = 1, played = false): Resume => ({
  Id: id, Name: name, Type: 'Movie', RunTimeTicks: runSec * TICKS, UserData: { PlaybackPositionTicks: posSec * TICKS, Played: played, LastPlayedDate: daysAgo(lastDaysAgo).toISOString() },
})
const episode = (id: string, series: string, seriesId: string, s: number, e: number, posSec: number, runSec: number, lastDaysAgo = 1): Resume => ({
  Id: id, Name: `Ep ${e}`, Type: 'Episode', SeriesName: series, SeriesId: seriesId, ParentIndexNumber: s, IndexNumber: e, RunTimeTicks: runSec * TICKS,
  UserData: { PlaybackPositionTicks: posSec * TICKS, LastPlayedDate: daysAgo(lastDaysAgo).toISOString() },
})
let n = 0
/** A Playback Reporting row: a short piece of a sitting, as Jellyfin really saves them. */
const row = (itemId: string, at: Date, sec: number, d: Record<string, unknown>): NewEvent => ({
  source: 'jellyfin', kind: 'watch', startAt: at, endAt: new Date(at.getTime() + sec * 1000), externalId: `pr:${n++}`,
  data: { itemId, durationSec: sec, ...d },
})

async function setup(resume: Resume[], extra: Record<string, unknown> = {}) {
  const db = await createTestDb()
  forgetExcluded()
  await setSourceConfig(db, 'jellyfin', { baseUrl: 'http://jf', apiKey: 'k', userId: 'u1' })
  const fetch = fakeFetch({ '/Items/Resume': { Items: resume }, ...extra })
  return { db, fetch }
}
const titles = async (db: Db, fetch: typeof globalThis.fetch) => (await buildContinue(db, NOW, fetch)).map(c => c.title)

test("a finished film isn't continue watching", async () => {
  const { db, fetch } = await setup([film('fall', 'The Fall Guy', 8000, 8786, 1, true)])
  await upsertEvents(db, [84, 226, 216, 113, 42].map((s, i) => row('fall', daysAgo(1 + i / 10), s, { name: 'The Fall Guy', itemType: 'Movie', runtimeSec: 8786 })))
  expect(await titles(db, fetch)).toEqual([])
})

test('a film under 10 minutes in is left out', async () => {
  const a = await setup([film('f1', 'Short start', 540, 6000)])
  expect(await titles(a.db, a.fetch)).toEqual([])
  const b = await setup([film('f1', 'Past ten', 660, 6000)])
  const [c] = await buildContinue(b.db, NOW, b.fetch)
  expect(c).toMatchObject({ title: 'Past ten', kind: 'film', nextUp: false, image: '/api/images/jellyfin/f1' })
  expect(c!.sub).toContain('stopped at 11 m')
  expect(c!.progress).toBeCloseTo(0.11, 2)
})

test('an episode in progress shows its position from Jellyfin', async () => {
  const { db, fetch } = await setup([episode('e5', 'The Good Doctor', 'GD', 3, 5, 23 * 60, 43 * 60)])
  const [c] = await buildContinue(db, NOW, fetch)
  expect(c).toMatchObject({ title: 'The Good Doctor', sub: 'S3 E5 · 20 of 43 m left', kind: 'episode', nextUp: false, image: '/api/images/jellyfin-series/GD' })
})

test('next up only for series watched in the last 7 days', async () => {
  const { db, fetch } = await setup([], {
    'SeriesId=FR': { Items: [{ Id: 'fr10', Name: "Rachel's Going Away Party", SeriesName: 'Friends', SeriesId: 'FR', ParentIndexNumber: 10, IndexNumber: 17, Type: 'Episode' }] },
    'SeriesId=CH': { Items: [{ Id: 'ch2', Name: 'Next', SeriesName: 'Chuck', SeriesId: 'CH', ParentIndexNumber: 1, IndexNumber: 2, Type: 'Episode' }] },
  })
  await upsertEvents(db, [
    row('fr9', daysAgo(2), 1300, { name: 'Ep', itemType: 'Episode', series: 'Friends', seriesId: 'FR', runtimeSec: 1320 }),
    row('ch1', daysAgo(9), 2500, { name: 'Ep', itemType: 'Episode', series: 'Chuck', seriesId: 'CH', runtimeSec: 2600 }),
  ])
  const list = await buildContinue(db, NOW, fetch)
  expect(list.map(c => [c.title, c.nextUp, c.itemId])).toEqual([['Friends', true, 'fr10']])
  expect(list[0]!.sub).toBe('S10 E17 · next up')
  expect(fetch.calls.some(c => c.url.includes('SeriesId=CH'))).toBe(false)
})

test('a series with an episode in progress has no next-up tile too', async () => {
  const { db, fetch } = await setup([episode('fr10', 'Friends', 'FR', 10, 17, 300, 1320)], {
    'SeriesId=FR': { Items: [{ Id: 'fr11', Name: 'Other', SeriesName: 'Friends', SeriesId: 'FR', ParentIndexNumber: 10, IndexNumber: 18, Type: 'Episode' }] },
  })
  await upsertEvents(db, [row('fr9', daysAgo(1), 1300, { name: 'Ep', itemType: 'Episode', series: 'Friends', seriesId: 'FR', runtimeSec: 1320 })])
  const list = await buildContinue(db, NOW, fetch)
  expect(list.map(c => [c.title, c.nextUp])).toEqual([['Friends', false]])
})

test('Jellyfin unreachable → empty, no guess', async () => {
  const db = await createTestDb()
  await setSourceConfig(db, 'jellyfin', { baseUrl: 'http://jf', apiKey: 'k', userId: 'u1' })
  await upsertEvents(db, [row('nov', daysAgo(1), 77, { name: 'Novocaine', itemType: 'Movie', runtimeSec: 6578 })])
  const down = (async () => { throw new TypeError('fetch failed') }) as unknown as typeof fetch
  expect(await buildContinue(db, NOW, down)).toEqual([])
  expect(await continueWatching(db, NOW, down)).toEqual([])
})

test('trailers are left out of continue', async () => {
  const { db, fetch } = await setup([film('trailer1', 'A trailer', 700, 1000)])
  await setSetting(db, 'jellyfin.excludedItemIds', { libraries: ['Trailers'], ids: ['trailer1'], at: NOW.toISOString() })
  expect(await titles(db, fetch)).toEqual([])
})

test("Today's card: the same rules, at most three, newest first", async () => {
  const { db, fetch } = await setup([
    film('a', 'A', 1200, 6000, 4), film('b', 'B', 1200, 6000, 3), film('c', 'C', 1200, 6000, 2), film('d', 'D', 1200, 6000, 1), film('e', 'Done', 5900, 6000, 0),
  ])
  const list = await continueWatching(db, NOW, fetch)
  expect(list.map(x => x.title)).toEqual(['D', 'C', 'B'])
  expect(list[0]).toEqual({ itemId: 'd', title: 'D', sub: 'stopped at 20 m', progress: 0.2, kind: 'film' })
})
