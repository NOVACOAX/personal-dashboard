import { loadPhotoInfo, videoResponse } from '../../server/photos/media'
import { fakeFetch } from '../helpers/fetch'

const cfg = { baseUrl: 'http://im/', apiKey: 'k' }
const ID = '00000000-0000-4000-8000-000000000001'

/** A fetch that answers like Immich's video playback: 206 for a Range, 200 for the whole file. */
function videoFetch() {
  const calls: { url: string; headers: Headers }[] = []
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    calls.push({ url: String(input), headers })
    const range = headers.get('range')
    if (range) {
      return new Response(new Uint8Array(100), { status: 206, headers: { 'content-type': 'video/mp4', 'content-range': 'bytes 0-99/5000', 'accept-ranges': 'bytes', 'content-length': '100' } })
    }
    return new Response(new Uint8Array(5000), { status: 200, headers: { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-length': '5000' } })
  }) as typeof fetch
  return { fn, calls }
}

describe('videoResponse', () => {
  test('passes a Range through and answers 206 with Content-Range', async () => {
    const { fn, calls } = videoFetch()
    const r = await videoResponse(cfg, ID, 'bytes=0-99', fn)
    expect(calls[0]!.url).toBe(`http://im/api/assets/${ID}/video/playback`)
    expect(calls[0]!.headers.get('range')).toBe('bytes=0-99')
    expect(calls[0]!.headers.get('x-api-key')).toBe('k')
    expect(r.status).toBe(206)
    expect(r.headers).toMatchObject({ 'Content-Range': 'bytes 0-99/5000', 'Accept-Ranges': 'bytes', 'Content-Length': '100', 'Content-Type': 'video/mp4' })
    expect(r.body).toBeTruthy()
  })

  test('without a Range: 200 and the whole length', async () => {
    const { fn, calls } = videoFetch()
    const r = await videoResponse(cfg, ID, undefined, fn)
    expect(calls[0]!.headers.has('range')).toBe(false)
    expect(r.status).toBe(200)
    expect(r.headers['Content-Length']).toBe('5000')
    expect(r.headers['Content-Range']).toBeUndefined()
  })

  test('a bad id, no Immich, a missing asset, Immich down', async () => {
    await expect(videoResponse(cfg, 'nope', undefined, videoFetch().fn)).rejects.toMatchObject({ statusCode: 400 })
    await expect(videoResponse(null, ID, undefined, videoFetch().fn)).rejects.toMatchObject({ statusCode: 404 })
    await expect(videoResponse(cfg, ID, undefined, fakeFetch({}))).rejects.toMatchObject({ statusCode: 404 })
    await expect(videoResponse(cfg, ID, undefined, fakeFetch({ '/video/playback': { status: 500 } }))).rejects.toMatchObject({ statusCode: 502 })
    const down = (async () => { throw new TypeError('fetch failed') }) as unknown as typeof fetch
    await expect(videoResponse(cfg, ID, undefined, down)).rejects.toMatchObject({ statusCode: 502 })
  })
})

describe('loadPhotoInfo', () => {
  const asset = { id: ID, type: 'IMAGE', originalFileName: 'a.jpg', fileCreatedAt: '2026-11-17T07:30:00.000Z', localDateTime: '2026-11-17T10:30:00.000Z', duration: null, isFavorite: false, exifInfo: { city: 'Nairobi', country: 'Kenya' }, people: [] }

  test('maps the asset', async () => {
    const info = await loadPhotoInfo(cfg, ID, fakeFetch({ [`/api/assets/${ID}`]: asset }))
    expect(info).toMatchObject({ id: ID, place: 'Nairobi, Kenya', isVideo: false })
  })

  test('400 bad id, 404 not connected or no such asset, 502 unreachable', async () => {
    await expect(loadPhotoInfo(cfg, '../etc', fakeFetch({}))).rejects.toMatchObject({ statusCode: 400 })
    await expect(loadPhotoInfo(null, ID, fakeFetch({}))).rejects.toMatchObject({ statusCode: 404, statusMessage: 'Immich is not connected' })
    await expect(loadPhotoInfo(cfg, ID, fakeFetch({}))).rejects.toMatchObject({ statusCode: 404 })
    await expect(loadPhotoInfo(cfg, ID, fakeFetch({ '/api/assets/': { status: 400 } }))).rejects.toMatchObject({ statusCode: 404 })
    await expect(loadPhotoInfo(cfg, ID, fakeFetch({ '/api/assets/': { status: 503 } }))).rejects.toMatchObject({ statusCode: 502 })
    const down = (async () => { throw new TypeError('fetch failed') }) as unknown as typeof fetch
    await expect(loadPhotoInfo(cfg, ID, down)).rejects.toMatchObject({ statusCode: 502 })
  })
})

describe('pipeVideo (the stream from Immich to the browser)', () => {
  /** An Immich that hands out up to 1000 chunks of 64 KB, one per pull, and remembers the request's signal. */
  function endlessImmich() {
    const seen = { pulls: 0, signal: null as AbortSignal | null }
    const fn = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      seen.signal = init?.signal ?? null
      const body = new ReadableStream<Uint8Array>({
        pull(c) { seen.pulls++; if (seen.pulls > 1000) c.close(); else c.enqueue(new Uint8Array(65_536)) },
      }, { highWaterMark: 1 })
      return new Response(body, { status: 206, headers: { 'content-type': 'video/mp4', 'content-range': 'bytes 0-65535999/65536000' } })
    }) as typeof fetch
    return { fn, seen }
  }
  const tick = (ms = 30) => new Promise(r => setTimeout(r, ms))

  test('a browser that stops reading holds back the read from Immich (backpressure)', async () => {
    const { Writable } = await import('node:stream')
    const { pipeVideo } = await import('../../server/photos/media')
    const { fn, seen } = endlessImmich()
    const v = await videoResponse(cfg, ID, 'bytes=0-', fn)
    // A browser whose buffer is full: accepts writes but never acknowledges them.
    const stuck = new Writable({ highWaterMark: 65_536, write(_chunk, _enc, _cb) { /* never calls back */ } })
    void pipeVideo(v, stuck)
    await tick(200)
    expect(seen.pulls).toBeLessThan(40)
    stuck.destroy()
  })

  test('the browser hanging up aborts the request to Immich', async () => {
    const { Writable } = await import('node:stream')
    const { pipeVideo } = await import('../../server/photos/media')
    const { fn, seen } = endlessImmich()
    const v = await videoResponse(cfg, ID, 'bytes=0-', fn)
    const browser = new Writable({ write(_chunk, _enc, cb) { setTimeout(cb, 1) } })
    const done = pipeVideo(v, browser)
    await tick()
    browser.destroy() // closed the viewer / seeked elsewhere
    await done
    expect(seen.signal?.aborted).toBe(true)
    const pullsAtClose = seen.pulls
    await tick(100)
    expect(seen.pulls).toBe(pullsAtClose)
  })

  test('a whole video reaches the browser', async () => {
    const { Writable } = await import('node:stream')
    const { pipeVideo } = await import('../../server/photos/media')
    const { fn } = videoFetch()
    const v = await videoResponse(cfg, ID, undefined, fn)
    let bytes = 0
    const browser = new Writable({ write(chunk, _enc, cb) { bytes += chunk.length; cb() } })
    await pipeVideo(v, browser)
    expect(bytes).toBe(5000)
  })
})
