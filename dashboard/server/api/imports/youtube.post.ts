import { getDb } from '../../db/client'
import { startYoutubeImport } from '../../sources/youtube/importTakeout'

const MAX_BYTES = 200 * 1024 * 1024

/** Upload a Google Takeout zip (or its `watch-history.json`). The import runs in the background; poll …/status. */
export default defineEventHandler(async (event) => {
  const length = Number(getHeader(event, 'content-length') ?? Number.NaN)
  if (!Number.isFinite(length)) throw createError({ statusCode: 411, statusMessage: 'Upload needs a Content-Length header' })
  if (length > MAX_BYTES) throw createError({ statusCode: 413, statusMessage: 'Upload is larger than 200 MB; export only "YouTube and YouTube Music" history' })
  const parts = await readMultipartFormData(event)
  const files = (parts ?? []).filter(p => p.filename).map(p => ({ filename: p.filename!, bytes: p.data }))
  if (!files.length) throw createError({ statusCode: 400, statusMessage: 'No files uploaded' })
  try {
    await startYoutubeImport(getDb(), files, process.env.IMPORT_DIR ?? '/data/imports')
  } catch (err) {
    throw createError({ statusCode: 409, statusMessage: err instanceof Error ? err.message : String(err) })
  }
  setResponseStatus(event, 202)
  return { started: true }
})
