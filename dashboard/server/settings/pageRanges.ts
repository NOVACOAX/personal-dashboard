import { z } from 'zod'
import type { Db } from '../db/client'
import type { PickedRange, RangePage } from '../../shared/ranges'
import { isRangeFor, isRangePage, RANGE_PAGES } from '../../shared/ranges'
import { getSetting, setSetting } from './store'

// Each data page's last range choice (setting ui.pageRanges), so the phone and the Mac open on the same range.
const KEY = 'ui.pageRanges'
export type PageRanges = Partial<Record<RangePage, PickedRange>>

/** The saved ranges; an entry its page can no longer show (or anything unreadable) is left out. */
export async function getPageRanges(db: Db): Promise<PageRanges> {
  const stored = await getSetting<unknown>(db, KEY)
  if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return {}
  const out: PageRanges = {}
  for (const [page, range] of Object.entries(stored)) if (isRangePage(page) && isRangeFor(page, range)) out[page] = range
  return out
}

/** Save one page's range; returns every page's. */
export async function savePageRange(db: Db, page: RangePage, range: PickedRange): Promise<PageRanges> {
  const all = { ...(await getPageRanges(db)), [page]: range }
  await setSetting(db, KEY, all)
  return all
}

export const PageRangeBody = z.object({
  page: z.enum(Object.keys(RANGE_PAGES) as [RangePage, ...RangePage[]]),
  range: z.unknown(),
}).refine(b => isRangeFor(b.page, b.range), { message: 'Not a range this page can show', path: ['range'] })
  .transform(b => ({ page: b.page, range: b.range as PickedRange }))
