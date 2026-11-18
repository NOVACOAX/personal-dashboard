import { createReadStream } from 'node:fs'
import { createError, type H3Event, sendStream, setResponseHeaders } from 'h3'
import { getDb } from '../db/client'
import { getCachedImage, ImageFetchError, imageCacheDir, imageErrorStatus } from './cache'
import { IMAGE_ID, imageFetcher, isImageKind } from './sources'

/** Shared by every image route: validate, serve from the cache (fetching on a miss), map failures to 400/404/502. */
export async function serveImage(event: H3Event, kind: string, id: string) {
  if (!isImageKind(kind)) throw createError({ statusCode: 400, statusMessage: 'Unknown image kind' })
  if (!IMAGE_ID.test(id)) throw createError({ statusCode: 400, statusMessage: 'Bad image id' })
  try {
    const fetcher = await imageFetcher(getDb(), kind, id)
    const { file, contentType } = await getCachedImage({ dir: imageCacheDir(), key: `${kind}/${id}`, fetcher })
    setResponseHeaders(event, { 'Content-Type': contentType, 'Cache-Control': 'private, max-age=604800' })
    return sendStream(event, createReadStream(file))
  } catch (err) {
    if (err instanceof ImageFetchError) throw createError({ statusCode: imageErrorStatus(err), statusMessage: err.message })
    throw err
  }
}
