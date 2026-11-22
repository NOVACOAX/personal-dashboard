import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createTestDb } from '../helpers/db'
import { listEvents } from '../../server/events/store'
import { AdbError } from '../../server/lib/adb'
import { runJob } from '../../server/jobs/runner'
import { getSetting } from '../../server/settings/store'
import { type TvYoutubeState, advanceTvYoutube, makeTvYoutube } from '../../server/sources/tv/youtube'
import { buildNow } from '../../server/now/view'

const T0 = Date.parse('2026-11-21T18:00:00Z')
const at = (min: number) => new Date(T0 + min * 60_000)
const playing = (title: string, positionMs = 0) => ({ title, channel: 'Africa Explained', state: 'playing' as const, positionMs })

function run(samples: (ReturnType<typeof playing> | null)[], start = 0) {
  let state: TvYoutubeState | null = null
  const closed = []
  samples.forEach((s, i) => {
    const r = advanceTvYoutube(state, s, at(start + i))
    state = r.state
    closed.push(...r.closed)
  })
  return { state, closed }
}

test('5 playing samples a minute apart → 240 s', () => {
  const { state } = run([playing('A'), playing('A'), playing('A'), playing('A'), playing('A')])
  expect(state).toMatchObject({ title: 'A', seconds: 240, startedAt: at(0).toISOString(), lastPlayingAt: at(4).toISOString() })
})

test('a title change closes with the right seconds', () => {
  const { state, closed } = run([playing('A'), playing('A'), playing('A'), playing('B')])
  expect(closed).toHaveLength(1)
  expect(closed[0]).toMatchObject({
    source: 'youtube', kind: 'watch', externalId: `tv:${at(0).getTime()}`, device: 'tv', startAt: at(0), endAt: at(2),
    data: { title: 'A', channel: 'Africa Explained', seconds: 120, device: 'tv', origin: 'tv', owner: null },
  })
  expect(state).toMatchObject({ title: 'B', seconds: 0 })
})

test('the TV going away closes the span at its last playing sample', () => {
  // Playing for 3 minutes, then nothing at all for 4 (TV off): it closes at minute 2, not at "now".
  const { state, closed } = run([playing('A'), playing('A'), playing('A'), null, null, null, null])
  expect(state).toBeNull()
  expect(closed).toHaveLength(1)
  expect(closed[0]!.endAt).toEqual(at(2))
  expect(closed[0]!.data).toMatchObject({ seconds: 120 })
})

test('paused samples add nothing; a gap is capped at 90 s', () => {
  const s = { ...playing('A'), state: 'paused' as const }
  const { state } = run([playing('A'), s, s, playing('A')])
  expect(state!.seconds).toBe(60)
  let st: TvYoutubeState | null = advanceTvYoutube(null, playing('A'), at(0)).state
  st = advanceTvYoutube(st, playing('A'), at(2)).state
  expect(st!.seconds).toBe(90)
})

test('a 5 s span makes no event', () => {
  const a = advanceTvYoutube(null, playing('A'), new Date(T0)).state
  const b = advanceTvYoutube(a, playing('A'), new Date(T0 + 5000)).state
  expect(advanceTvYoutube(b, playing('B'), new Date(T0 + 6000)).closed).toEqual([])
})

test('the job: unreachable is a skip, and the next minute adb is not called', async () => {
  const db = await createTestDb()
  let calls = 0
  const job = makeTvYoutube({ shell: async () => { calls++; throw new AdbError('unreachable', 'failed to connect') } })
  expect((await runJob(db, job, { fetch, now: () => at(0) })).stats).toEqual({ skipped: 'tv-unreachable' })
  expect((await runJob(db, job, { fetch, now: () => at(1) })).stats).toEqual({ skipped: 'tv-backoff' })
  expect(calls).toBe(1)
  expect((await runJob(db, job, { fetch, now: () => at(11) })).stats).toEqual({ skipped: 'tv-unreachable' })
  expect(calls).toBe(2)
})

test('the job samples YouTube on the TV into tv.now and closes spans into events', async () => {
  const db = await createTestDb()
  const dump = readFileSync(join(__dirname, '../fixtures/tv/media-session-youtube.txt'), 'utf8')
  let text = dump
  const job = makeTvYoutube({ shell: async () => text })
  for (let i = 0; i < 3; i++) await runJob(db, job, { fetch, now: () => at(i) })
  const now = await getSetting<{ item: { title: string } | null }>(db, 'tv.now')
  expect(now?.item).toMatchObject({ source: 'youtube', kind: 'youtube', title: 'Why Kenya Is BOOMING, Part 2', subtitle: 'Africa Explained', device: "Living Room TV", progressMs: 95310 })
  expect((await buildNow(db, at(2))).watching.map(i => i.title)).toEqual(['Why Kenya Is BOOMING, Part 2'])
  text = dump.replace('Why Kenya Is BOOMING, Part 2', 'Next video')
  await runJob(db, job, { fetch, now: () => at(3) })
  const evs = await listEvents(db, { from: at(-10), to: at(10), sources: ['youtube'] })
  expect(evs.map(e => [e.data.title, e.data.seconds])).toEqual([['Why Kenya Is BOOMING, Part 2', 120]])
})
