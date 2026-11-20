import { getDb } from '../../../db/client'
import { getSourceConfig } from '../../../lib/sourceConfig'
import { loadPhotoInfo, MediaError } from '../../../photos/media'
import type { ImmichConfig } from '../../../sources/immich/client'

/** The media viewer's info panel: date, place, camera, exposure, people, size. Read from Immich, nothing stored. */
export default defineEventHandler(async (event) => {
  try {
    return await loadPhotoInfo(await getSourceConfig<ImmichConfig>(getDb(), 'immich'), getRouterParam(event, 'id') ?? '', fetch)
  } catch (e) {
    if (e instanceof MediaError) throw createError({ statusCode: e.statusCode, statusMessage: e.statusMessage })
    throw e
  }
})
