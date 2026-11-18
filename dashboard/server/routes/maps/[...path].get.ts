import { sendStream, setResponseHeaders, setResponseStatus } from 'h3'
import { mapsDir, serveMapFile } from '../../maps/serve'

/** Self-hosted map tiles, glyphs and sprites. Auth: server/middleware/auth.ts protects /maps/. */
export default defineEventHandler(async (event) => {
  const res = await serveMapFile(mapsDir(), getRouterParam(event, 'path') ?? '', getHeader(event, 'range'))
  if (res.status === 400 || res.status === 404) throw createError({ statusCode: res.status, statusMessage: res.message })
  setResponseStatus(event, res.status)
  setResponseHeaders(event, res.headers)
  return res.stream ? sendStream(event, res.stream) : ''
})
