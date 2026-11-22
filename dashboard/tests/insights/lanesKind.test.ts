import type { EventRow } from '../../server/events/store'
import { laneOf } from '../../server/insights/lanes'

const ev = (source: string, kind: string, data: Record<string, unknown>) => ({ source, kind, data } as unknown as EventRow)

test('watching lanes follow watchKind: TV counts, trailers and other types do not; YouTube music is music', () => {
  expect(laneOf(ev('jellyfin', 'watch', { itemType: 'TvChannel' }))).toBe('watching')
  expect(laneOf(ev('jellyfin', 'watch', { itemType: 'Movie' }))).toBe('watching')
  expect(laneOf(ev('jellyfin', 'watch', { itemType: 'Audio' }))).toBe('music')
  expect(laneOf(ev('jellyfin', 'watch', { itemType: 'Trailer' }))).toBeNull()
  expect(laneOf(ev('youtube', 'watch', { videoId: 'x', owner: 'mine' }))).toBe('watching')
  // TV YouTube nobody has matched to the user's account yet doesn't count.
  expect(laneOf(ev('youtube', 'watch', { title: 'x', owner: null }))).toBeNull()
  expect(laneOf(ev('youtube', 'watch', { videoId: 'x', music: true }))).toBe('music')
})
