import { sendStream, setResponseHeaders, setResponseStatus } from 'h3'
import { destroyStreamWithResponse, mapsDir, serveMapFile } from '../../maps/serve'

/** Self-hosted map tiles, glyphs and sprites. Auth: server/middleware/auth.ts protects /maps/. */
export default defineEventHandler(async (event) => {
  const res = await serveMapFile(mapsDir(), getRouterParam(event, 'path') ?? '', getHeader(event, 'range'))
  if (res.status === 400 || res.status === 404) throw createError({ statusCode: res.status, statusMessage: res.message })
  setResponseStatus(event, res.status)
  setResponseHeaders(event, res.headers)
  if (!res.stream) return ''
  destroyStreamWithResponse(event.node.res, res.stream)
  return sendStream(event, res.stream)
})
