import { serveImage } from '../../../images/serve'

/** A face crop from Immich, through the same cache as /api/images. */
export default defineEventHandler(event =>
  serveImage(event, 'immich-person', getRouterParam(event, 'id') ?? ''))
