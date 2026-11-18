import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import type { ServerResponse } from 'node:http'
import { finished, type Readable } from 'node:stream'

/** Where the map files live in the container (host: /DATA/AppData/personal-dashboard/maps, mounted read-only). */
export const mapsDir = () => process.env.MAPS_DIR ?? '/data/maps'

export type MapResponse = { status: number; headers: Record<string, string>; stream: Readable | null; message?: string }

const TYPES: Record<string, string> = {
  '.pmtiles': 'application/octet-stream',
  '.pbf': 'application/x-protobuf',
  '.json': 'application/json',
  '.png': 'image/png',
}
const CACHE = 'private, max-age=86400'
const fail = (status: number, message: string, headers: Record<string, string> = {}): MapResponse => ({ status, headers, stream: null, message })

/** The file a request path names inside `dir`, or a 400/404 response. Never touches anything outside `dir`. */
function locate(dir: string, rawPath: string): { rel: string } | MapResponse {
  let rel: string
  try { rel = decodeURIComponent(rawPath) } catch { return fail(400, 'Bad path') }
  if (rel.includes('\0') || rel.includes('\\') || rel.startsWith('/')) return fail(400, 'Bad path')
  if (rel.split('/').some(seg => seg === '..')) return fail(400, 'Bad path')
  return { rel }
}

/** `Range: bytes=a-b | a- | -n` against a file of `size` bytes. null = no usable single range (serve it all). */
function parseRange(header: string, size: number): { start: number; end: number } | 'unsatisfiable' | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!m || (m[1] === '' && m[2] === '')) return null
  let start: number
  let end: number
  if (m[1] === '') { // last n bytes
    const n = Number(m[2])
    if (n === 0 || size === 0) return 'unsatisfiable'
    start = Math.max(0, size - n)
    end = size - 1
  } else {
    start = Number(m[1])
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1)
    if (start >= size || end < start) return 'unsatisfiable'
  }
  return { start, end }
}

/** Serves one file under `dir` (whole, or the byte range asked for). The route only turns this into an H3 response. */
export async function serveMapFile(dir: string, rawPath: string, rangeHeader: string | undefined): Promise<MapResponse> {
  const found = locate(dir, rawPath)
  if ('status' in found) return found
  const root = resolve(dir)
  const file = resolve(join(root, found.rel))
  if (file === root) return fail(404, 'Not found') // the directory itself
  if (!file.startsWith(root + sep)) return fail(400, 'Bad path')

  const info = await stat(file).catch(() => null)
  if (!info?.isFile()) return fail(404, 'Not found')
  const size = info.size
  const base = {
    'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Cache-Control': CACHE,
  }

  const range = rangeHeader ? parseRange(rangeHeader, size) : null
  if (range === 'unsatisfiable') return fail(416, 'Range not satisfiable', { 'Content-Range': `bytes */${size}` })
  if (!range) return { status: 200, headers: { ...base, 'Content-Length': String(size) }, stream: size === 0 ? null : createReadStream(file) }
  return {
    status: 206,
    headers: { ...base, 'Content-Length': String(range.end - range.start + 1), 'Content-Range': `bytes ${range.start}-${range.end}/${size}` },
    stream: createReadStream(file, { start: range.start, end: range.end }),
  }
}

/**
 * Destroys `stream` when the response ends for any reason, including the client aborting mid-transfer or
 * the socket being gone already. h3's sendStream only calls `stream.abort?.()` on close, which an
 * fs.ReadStream does not have, so without this every aborted tile request would leak a file descriptor.
 */
export function destroyStreamWithResponse(res: ServerResponse, stream: Readable) {
  if (res.destroyed || res.writableFinished) { stream.destroy(); return }
  finished(res, () => { stream.destroy() })
}
