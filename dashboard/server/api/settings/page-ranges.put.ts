import { getDb } from '../../db/client'
import { PageRangeBody, savePageRange } from '../../settings/pageRanges'

/** Save one page's range: body { page, range }; answers every page's. */
export default defineEventHandler(async (event) => {
  const { page, range } = await readValidatedBody(event, PageRangeBody.parse)
  return savePageRange(getDb(), page, range)
})
