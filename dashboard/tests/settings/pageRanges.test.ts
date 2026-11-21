import { createTestDb } from '../helpers/db'
import { setSetting } from '../../server/settings/store'
import { getPageRanges, PageRangeBody, savePageRange } from '../../server/settings/pageRanges'

test('each page keeps its own range; saving again replaces only that page', async () => {
  const db = await createTestDb()
  expect(await getPageRanges(db)).toEqual({})
  await savePageRange(db, 'music', { preset: '7d' })
  expect(await savePageRange(db, 'places', { from: '2026-11-03', to: '2026-11-19' }))
    .toEqual({ music: { preset: '7d' }, places: { from: '2026-11-03', to: '2026-11-19' } })
  await savePageRange(db, 'music', { preset: 'year' })
  expect(await getPageRanges(db)).toEqual({ music: { preset: 'year' }, places: { from: '2026-11-03', to: '2026-11-19' } })
})

test('stored entries a page can no longer show are dropped when read', async () => {
  const db = await createTestDb()
  await setSetting(db, 'ui.pageRanges', { music: { preset: 'all' }, reading: 'x', places: { preset: 'all' }, nope: { preset: '7d' } })
  expect(await getPageRanges(db)).toEqual({ places: { preset: 'all' } })
})

test('stored junk that is not a map reads as nothing saved', async () => {
  const db = await createTestDb()
  await setSetting(db, 'ui.pageRanges', ['x'])
  expect(await getPageRanges(db)).toEqual({})
  await setSetting(db, 'ui.pageRanges', 'x')
  expect(await getPageRanges(db)).toEqual({})
})

test('saving drops stale entries too', async () => {
  const db = await createTestDb()
  await setSetting(db, 'ui.pageRanges', { music: { preset: 'all' } })
  expect(await savePageRange(db, 'places', { preset: '30d' })).toEqual({ places: { preset: '30d' } })
})

test('the body must name a page and a range that page can show', () => {
  expect(PageRangeBody.safeParse({ page: 'music', range: { preset: '7d' } }).success).toBe(true)
  expect(PageRangeBody.safeParse({ page: 'music', range: { from: '2024-01-01', to: '2026-11-21' } }).success).toBe(false)
  expect(PageRangeBody.safeParse({ page: 'nope', range: { preset: '7d' } }).success).toBe(false)
  expect(PageRangeBody.safeParse({ page: 'music', range: { preset: 'all' } }).success).toBe(false)
  expect(PageRangeBody.safeParse({ page: 'music' }).success).toBe(false)
})
