import { randomBytes } from 'node:crypto'
import { mkdir, readdir, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import sharp from 'sharp'

/** An image could not be fetched or decoded. `status` is the upstream status (404 = the source has no such image). */
export class ImageFetchError extends Error {
  constructor(public status: number, message = `Image fetch failed (${status})`) {
    super(message)
  }
}

/** Route status for a failed image fetch: 404 when the source has no such image, 502 for every other failure. */
export const imageErrorStatus = (err: ImageFetchError) => err.status === 404 ? 404 : 502

export const imageCacheDir = () => process.env.IMAGE_CACHE_DIR ?? '/data/cache/images'

const KEY = /^[a-z0-9-]{1,32}\/[A-Za-z0-9-]{1,64}$/
const TEMP_SUFFIX = '.tmp'
const TEMP_MAX_AGE_MS = 3_600_000

/**
 * Serves `<dir>/<key>.webp`, fetching, resizing (to fit `maxPx`, webp q80) and caching it on a miss.
 * The key is `<kind>/<id>` and is validated so it can never name a path outside `dir`.
 * Two concurrent misses may both fetch; the atomic rename keeps that safe.
 */
export async function getCachedImage(opts: {
  dir: string
  key: string
  fetcher: () => Promise<Response>
  maxPx?: number
  timeoutMs?: number
}): Promise<{ file: string; contentType: string }> {
  const { dir, key, fetcher, maxPx = 512, timeoutMs = 15_000 } = opts
  if (!KEY.test(key)) throw new Error(`Bad image cache key: ${key}`)
  const file = join(dir, `${key}.webp`)
  const contentType = 'image/webp'

  try {
    const now = new Date()
    await utimes(file, now, now) // touch: recently used files survive pruning
    return { file, contentType }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
  }

  const signal = AbortSignal.timeout(timeoutMs)
  const timedOut = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(new ImageFetchError(504, `Image fetch timed out after ${timeoutMs} ms`)), { once: true })
  })
  timedOut.catch(() => {}) // no one is listening once the fetch has won the race

  const body = await Promise.race([
    (async () => {
      try {
        const res = await fetcher()
        if (!res.ok) throw new ImageFetchError(res.status, `Upstream returned ${res.status}`)
        return Buffer.from(await res.arrayBuffer())
      } catch (err) {
        if (err instanceof ImageFetchError) throw err
        // An unreachable source ("fetch failed") or the fetcher's own timeout is a bad gateway, not a server bug.
        const name = (err as { name?: string } | null)?.name
        if (name === 'TimeoutError' || name === 'AbortError') throw new ImageFetchError(504, 'Image source timed out')
        throw new ImageFetchError(502, `Image source unreachable: ${err instanceof Error ? err.message : String(err)}`)
      }
    })(),
    timedOut,
  ])

  let out: Buffer
  try {
    out = await sharp(body).rotate().resize({ width: maxPx, height: maxPx, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer()
  } catch {
    throw new ImageFetchError(502, 'Upstream did not return a usable image')
  }

  await mkdir(dirname(file), { recursive: true })
  const temp = `${file}.${randomBytes(6).toString('hex')}${TEMP_SUFFIX}`
  try {
    await writeFile(temp, out)
    await rename(temp, file)
  } catch (err) {
    await rm(temp, { force: true })
    throw err
  }
  return { file, contentType }
}

/** Deletes the least recently used files until the cache is within `maxBytes`; stale temp files go too. */
export async function pruneImageCache(dir: string, maxBytes = 500 * 1024 * 1024): Promise<{ removed: number; bytes: number }> {
  let kinds
  try {
    kinds = await readdir(dir, { withFileTypes: true })
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { removed: 0, bytes: 0 }
    throw err
  }

  const now = Date.now()
  const files: { path: string; size: number; mtimeMs: number }[] = []
  let removed = 0
  for (const kind of kinds.filter(k => k.isDirectory())) {
    const kindDir = join(dir, kind.name)
    for (const name of await readdir(kindDir)) {
      const path = join(kindDir, name)
      const st = await stat(path).catch(() => null)
      if (!st?.isFile()) continue
      if (name.endsWith(TEMP_SUFFIX)) {
        if (now - st.mtimeMs > TEMP_MAX_AGE_MS) {
          await rm(path, { force: true })
          removed++
        }
        continue
      }
      files.push({ path, size: st.size, mtimeMs: st.mtimeMs })
    }
  }

  let bytes = files.reduce((sum, f) => sum + f.size, 0)
  for (const f of files.sort((a, b) => a.mtimeMs - b.mtimeMs)) {
    if (bytes <= maxBytes) break
    await rm(f.path, { force: true })
    bytes -= f.size
    removed++
  }
  return { removed, bytes }
}
