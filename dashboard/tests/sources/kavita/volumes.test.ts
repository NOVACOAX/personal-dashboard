import vols from '../../fixtures/kavita/volumes-goosebumps.json'
import history from '../../fixtures/kavita/reading-history.json'
import { BOOK_LIBRARY, splitPlan, toVolume, volumeTitle } from '../../../server/sources/kavita/volumes'
import { historyToEvents } from '../../../server/sources/kavita/map'
import type { KavitaVolumeDto, ReadingHistoryItem } from '../../../server/sources/kavita/client'

const v = vols as unknown as KavitaVolumeDto[]
const COMIC = 1

test("volumeTitle reads the chapter's title when the volume has only a number", () => {
  expect(volumeTitle(v[0]!, v[0]!.chapters[0])).toEqual({ number: 1, title: 'Welcome to Dead House' })
  expect(volumeTitle(v[1]!, v[1]!.chapters[0])).toEqual({ number: 2, title: 'Stay Out of the Basement' })
})

test('volumeTitle parses "1: Name" and falls back to the series name', () => {
  expect(volumeTitle({ ...v[0]!, name: '1: Welcome to Dead House', chapters: [] })).toEqual({ number: 1, title: 'Welcome to Dead House' })
  expect(volumeTitle({ ...v[0]!, name: '4', number: 4, chapters: [] }, undefined, 'Goosebumps')).toEqual({ number: 4, title: 'Goosebumps #4' })
})

test('splitPlan', () => {
  const many = Array.from({ length: 62 }, () => v[0]!)
  expect(BOOK_LIBRARY).toBe(2)
  expect(splitPlan(BOOK_LIBRARY, many)).toBe('split')
  expect(splitPlan(BOOK_LIBRARY, [v[0]!])).toBe('single')
  expect(splitPlan(COMIC, many.slice(0, 5))).toBe('single')
})

test('toVolume keeps pages, progress and chapter ids', () => {
  expect(toVolume(v[0]!, 'Goosebumps')).toEqual({ volumeId: 20, number: 1, title: 'Welcome to Dead House', pages: 20, pagesRead: 0, chapterIds: [20] })
})

test('history events carry the chapter ids they read', () => {
  const [e] = historyToEvents(history as unknown as ReadingHistoryItem[])
  expect(e!.data).toMatchObject({ seriesId: 1, chapterIds: [18], pagesRead: 6 })
})
