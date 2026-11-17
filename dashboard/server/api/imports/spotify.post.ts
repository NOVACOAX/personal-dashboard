import { getDb } from '../../db/client'
import { importSpotifyFiles } from '../../sources/spotify/importHistory'

const MAX_BYTES = 200 * 1024 * 1024

export default defineEventHandler(async (event) => {
  const length = Number(getHeader(event, 'content-length') ?? 0)
  if (length > MAX_BYTES) throw createError({ statusCode: 413, statusMessage: 'Upload is larger than 200 MB; upload the files in smaller groups' })
  const parts = await readMultipartFormData(event)
  const files = (parts ?? []).filter(p => p.filename).map(p => ({ filename: p.filename!, bytes: new Uint8Array(p.data) }))
  if (!files.length) throw createError({ statusCode: 400, statusMessage: 'No files uploaded' })
  return importSpotifyFiles(getDb(), files, process.env.IMPORT_DIR ?? '/data/imports')
})
