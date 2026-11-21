import { fmtElapsed, nowMeta, nowProgress, pollPlan } from '../../app/utils/now'
import type { NowItem } from '../../shared/types/now'

const AT = Date.parse('2026-11-21T18:00:00Z')
const item = (o: Partial<NowItem> = {}): NowItem => ({
  source: 'spotify', kind: 'track', title: 'Song', subtitle: 'A', image: null, isPlaying: true, progressMs: 60_000,
  durationMs: 200_000, device: 'The user’s MacBook', client: 'Spotify', sampledAt: new Date(AT).toISOString(), link: null, ...o,
})

describe('nowProgress', () => {
  test('playing: moves on from the sample', () => expect(nowProgress(item(), AT + 30_000)).toBe(90_000))
  test('capped at the duration', () => expect(nowProgress(item(), AT + 10 * 60_000)).toBe(200_000))
  test('paused: as sampled', () => expect(nowProgress(item({ isPlaying: false }), AT + 30_000)).toBe(60_000))
  test('live TV: as sampled', () => expect(nowProgress(item({ durationMs: null, kind: 'tv' }), AT + 30_000)).toBe(60_000))
  test('a clock behind the sample never goes backwards', () => expect(nowProgress(item(), AT - 5_000)).toBe(60_000))
})

describe('pollPlan', () => {
  test('hidden → idle', () => expect(pollPlan(false, AT, AT + 120_000)).toBe('idle'))
  test('visible, 59 s since → wait', () => expect(pollPlan(true, AT, AT + 59_000)).toBe('wait'))
  test('visible, 60 s since → fetch', () => expect(pollPlan(true, AT, AT + 60_000)).toBe('fetch'))
  test('never fetched → fetch', () => expect(pollPlan(true, null, AT)).toBe('fetch'))
})

test('fmtElapsed: m:ss under an hour, h:mm:ss over', () => {
  expect([fmtElapsed(0), fmtElapsed(65_000), fmtElapsed(59 * 60_000 + 59_000), fmtElapsed(95 * 60_000 + 12_000)])
    .toEqual(['0:00', '1:05', '59:59', '1:35:12'])
})

test('nowMeta names the device and the source', () => {
  expect(nowMeta(item())).toBe('on the user’s MacBook · Spotify')
  expect(nowMeta(item({ source: 'jellyfin', device: "Living Room TV" }))).toBe("on Living Room TV · Jellyfin")
  expect(nowMeta(item({ device: null }))).toBe('Spotify')
})
