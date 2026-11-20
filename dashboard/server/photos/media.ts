import { Readable, type Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { PhotoInfo } from '../../shared/types/photos'
import { HttpError } from '../lib/http'
import { type ImmichConfig, immichClient } from '../sources/immich/client'
import { photoInfoFrom } from '../sources/immich/info'

// The media viewer's two server parts: an asset's info (EXIF, place, people) and its video, both from Immich,
// nothing stored. Errors: 400 bad id, 404 Immich not connected or no such asset, 502 Immich unreachable or failing.

/** An HTTP failure for the route to pass on (h3 isn't importable outside Nitro, so the route converts it). */
export class MediaError extends Error {
  constructor(public statusCode: number, public statusMessage: string) { super(statusMessage) }
}
const createError = (e: { statusCode: number; statusMessage: string }) => new MediaError(e.statusCode, e.statusMessage)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function checkId(id: string) {
  if (!UUID.test(id)) throw createError({ statusCode: 400, statusMessage: 'Bad asset id' })
}
function connected(cfg: ImmichConfig | null): ImmichConfig {
  if (!cfg) throw createError({ statusCode: 404, statusMessage: 'Immich is not connected' })
  return cfg
}
/** Immich answers 400 for an id it doesn't have, 404 for some versions. */
const missing = (status: number) => status === 400 || status === 404
const unreachable = (e: unknown) => createError({ statusCode: 502, statusMessage: `Couldn't reach Immich: ${e instanceof Error ? e.message : String(e)}` })

export async function loadPhotoInfo(cfg: ImmichConfig | null, id: string, fetchFn: typeof fetch): Promise<PhotoInfo> {
  checkId(id)
  const client = immichClient(connected(cfg), fetchFn)
  try {
    return photoInfoFrom(await client.asset(id))
  } catch (e) {
    if (e instanceof HttpError && missing(e.status)) throw createError({ statusCode: 404, statusMessage: 'Immich has no such photo' })
    if (e instanceof HttpError) throw createError({ statusCode: 502, statusMessage: `Immich returned ${e.status}` })
    throw unreachable(e)
  }
}

/** `abort` cancels the request to Immich (the browser went away). */
export type VideoAnswer = { status: number; headers: Record<string, string>; body: ReadableStream<Uint8Array>; abort: () => void }

const PASSED = ['Content-Type', 'Content-Length', 'Content-Range', 'Accept-Ranges'] as const

/** Immich's playback stream for one video, with the request's Range passed through (so seeking works). */
export async function videoResponse(cfg: ImmichConfig | null, id: string, range: string | undefined, fetchFn: typeof fetch): Promise<VideoAnswer> {
  checkId(id)
  const client = immichClient(connected(cfg), fetchFn)
  // Only the wait for Immich's answer is limited; the body then streams as long as it plays.
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('timed out after 30000 ms')), 30_000)
  let res: Response
  try {
    res = await client.video(id, range, controller.signal)
  } catch (e) {
    throw unreachable(e)
  } finally {
    clearTimeout(timer)
  }
  if (missing(res.status)) throw createError({ statusCode: 404, statusMessage: 'Immich has no such video' })
  if (!res.ok || !res.body) throw createError({ statusCode: 502, statusMessage: `Immich returned ${res.status}` })
  const headers: Record<string, string> = { 'Cache-Control': 'private, max-age=86400' }
  for (const h of PASSED) {
    const v = res.headers.get(h)
    if (v) headers[h] = v
  }
  return { status: res.status, headers, body: res.body, abort: () => controller.abort(new Error('the browser closed the video')) }
}

/**
 * Sends the video on to the browser, reading from Immich only as fast as the browser takes it (a paused <video>
 * stops reading, so Immich stops sending), and aborting the request to Immich when the browser hangs up (seeking,
 * closing the viewer), so nothing keeps streaming into a closed connection.
 */
export async function pipeVideo(v: VideoAnswer, res: Writable): Promise<void> {
  const src = Readable.fromWeb(v.body as import('node:stream/web').ReadableStream<Uint8Array>, { highWaterMark: 4 })
  const stop = () => { v.abort(); src.destroy() }
  res.once('close', stop)
  try {
    await pipeline(src, res)
  } catch {
    stop() // the browser went away mid-video, or Immich broke off: both ends are closed
  } finally {
    res.off('close', stop)
  }
}
