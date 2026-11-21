import { getDb } from '../../db/client'
import { getPageRanges } from '../../settings/pageRanges'

/** Each data page's last range choice. */
export default defineEventHandler(() => getPageRanges(getDb()))
