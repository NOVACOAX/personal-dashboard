import { getDb } from '../../../db/client'
import { getSourceConfig } from '../../../lib/sourceConfig'
import { MediaError, pipeVideo, videoResponse } from '../../../photos/media'
import type { ImmichConfig } from '../../../sources/immich/client'

/** Streams a video from Immich for the media viewer, passing Range through so it can seek. Nothing is stored. */
export default defineEventHandler(async (event) => {
  try {
    const cfg = await getSourceConfig<ImmichConfig>(getDb(), 'immich')
    const v = await videoResponse(cfg, getRouterParam(event, 'id') ?? '', getRequestHeader(event, 'range'), fetch)
    setResponseStatus(event, v.status)
    setResponseHeaders(event, v.headers)
    await pipeVideo(v, event.node.res)
  } catch (e) {
    if (e instanceof MediaError) throw createError({ statusCode: e.statusCode, statusMessage: e.statusMessage })
    throw e
  }
})
