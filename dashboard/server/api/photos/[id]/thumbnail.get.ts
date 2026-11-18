import { getDb } from '../../../db/client'
import { getSourceConfig } from '../../../lib/sourceConfig'
import { type ImmichConfig, immichClient } from '../../../sources/immich/client'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Streams a photo preview from Immich; nothing is copied or stored. Login/token required like every API route. */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? ''
  if (!UUID.test(id)) throw createError({ statusCode: 400, statusMessage: 'Bad asset id' })
  const size = getQuery(event).size === 'preview' ? 'preview' : 'thumbnail'
  const cfg = await getSourceConfig<ImmichConfig>(getDb(), 'immich')
  if (!cfg) throw createError({ statusCode: 404, statusMessage: 'Immich is not connected' })
  const res = await immichClient(cfg, fetch).thumbnail(id, size)
  if (!res.ok || !res.body) throw createError({ statusCode: res.status === 404 ? 404 : 502, statusMessage: `Immich returned ${res.status}` })
  setResponseHeaders(event, {
    'Content-Type': res.headers.get('content-type') ?? 'image/jpeg',
    'Cache-Control': 'private, max-age=86400',
  })
  return sendStream(event, res.body)
})
