import { z } from 'zod'
import { getDb } from '../../db/client'
import { listPhotos } from '../../insights/photos'
import { YmdDay } from '../../insights/window'
import { rangeWindow } from '../../places/range'

const MAX_DAYS = 31
const Query = z.object({ from: YmdDay, to: YmdDay })
  .refine(q => q.to >= q.from && (Date.parse(`${q.to}T00:00:00Z`) - Date.parse(`${q.from}T00:00:00Z`)) / 86_400_000 <= MAX_DAYS - 1, 'Range must be at most 31 days')

/** Photos and videos taken over a range of days (both included), for maps and grids. */
export default defineEventHandler(async (event) => {
  const { from, to } = rangeWindow(await getValidatedQuery(event, Query.parse))
  return (await listPhotos(getDb(), from, to)).map(p => ({ id: p.id, at: p.at.toISOString(), lat: p.lat, lon: p.lon, personIds: p.personIds, isVideo: p.isVideo, durationSec: p.durationSec }))
})
