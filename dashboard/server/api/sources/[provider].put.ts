import { saveSourceConfig } from '../../sources/saveSourceConfig'

/** PUT /api/sources/<immich|kavita>. Sources with their own folder (jellyfin, opengym) have `<name>/index.put.ts`. */
export default defineEventHandler(event => saveSourceConfig(event, getRouterParam(event, 'provider') ?? ''))
