import { serveImage } from '../../../images/serve'

/** Source images (Spotify artists, Jellyfin items, …), resized and cached on the server so the browser never contacts the source. */
export default defineEventHandler(event =>
  serveImage(event, getRouterParam(event, 'kind') ?? '', getRouterParam(event, 'id') ?? ''))
