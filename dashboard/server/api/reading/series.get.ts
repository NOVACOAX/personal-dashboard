import { getDb } from '../../db/client'
import { listSeries } from '../../books/series'

/** The split Kavita series, for the Library's Series view. */
export default defineEventHandler(() => listSeries(getDb()))
