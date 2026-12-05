import { mkdtemp, mkdir, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getCachedImage, ImageFetchError, imageErrorStatus, pruneImageCache } from '../../server/images/cache'
import { IMAGE_ID, imageFetcher } from '../../server/images/sources'
import { putSnapshot } from '../../server/snapshots/store'
import { upsertEvents } from '../../server/events/store'
import { setSourceConfig } from '../../server/lib/sourceConfig'
import { setSetting } from '../../server/settings/store'
import { createTestDb } from '../helpers/db'

let dir: string
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'img-cache-')) })
afterEach(async () => { await rm(dir, { recursive: true, force: true }) })

const png = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: '#c33' } }).png().toBuffer()
const ok = async (w = 100, h = 100) => new Response(new Uint8Array(await png(w, h)), { headers: { 'content-type': 'image/png' } })

describe('getCachedImage', () => {
  const files = async () => (await readdir(dir, { recursive: true, withFileTypes: true })).filter(e => e.isFile()).map(e => e.name)

  it('a hit does not call the fetcher again', async () => {
    const fetcher = vi.fn(() => ok())
    const first = await getCachedImage({ dir, key: 'jellyfin/abc', fetcher })
    expect(first.contentType).toBe('image/webp')
    const old = new Date(Date.now() - 3600_000)
    await utimes(first.file, old, old)
    const second = await getCachedImage({ dir, key: 'jellyfin/abc', fetcher })
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(second.file).toBe(first.file)
    expect((await stat(second.file)).mtimeMs).toBeGreaterThan(old.getTime() + 1000)
  })

  it('images are resized to fit 512 px', async () => {
    const { file } = await getCachedImage({ dir, key: 'jellyfin/big', fetcher: () => ok(2000, 1000) })
    const meta = await sharp(file).metadata()
    expect(meta.format).toBe('webp')
    expect(meta.width).toBe(512)
    expect(meta.height).toBe(256)
  })

  it('does not enlarge small images', async () => {
    const { file } = await getCachedImage({ dir, key: 'jellyfin/small', fetcher: () => ok(64, 64) })
    expect((await sharp(file).metadata()).width).toBe(64)
  })

  it('a failed fetch is not cached and returns 502', async () => {
    const err = await getCachedImage({ dir, key: 'jellyfin/bad', fetcher: async () => new Response('no', { status: 503 }) }).catch(e => e)
    expect(err).toBeInstanceOf(ImageFetchError)
    expect(err.status).toBe(503)
    expect(await files()).toEqual([])
  })

  it('a timeout throws and writes nothing', async () => {
    const err = await getCachedImage({ dir, key: 'jellyfin/slow', timeoutMs: 30, fetcher: () => new Promise<Response>(() => {}) }).catch(e => e)
    expect(err).toBeInstanceOf(ImageFetchError)
    expect(err.status).toBe(504)
    expect(await files()).toEqual([])
  })

  it('an unreachable source (fetch throws) is a 502 and writes nothing', async () => {
    const err = await getCachedImage({ dir, key: 'jellyfin/down', fetcher: () => Promise.reject(new TypeError('fetch failed')) }).catch(e => e)
    expect(err).toBeInstanceOf(ImageFetchError)
    expect(err.status).toBe(502)
    expect(await files()).toEqual([])
  })

  it("the fetcher's own timeout is a 504 and writes nothing", async () => {
    const err = await getCachedImage({ dir, key: 'jellyfin/late', fetcher: () => Promise.reject(new DOMException('timed out', 'TimeoutError')) }).catch(e => e)
    expect(err).toBeInstanceOf(ImageFetchError)
    expect(err.status).toBe(504)
    expect(await files()).toEqual([])
  })

  it('undecodable data is a 502 and writes nothing', async () => {
    const err = await getCachedImage({ dir, key: 'jellyfin/junk', fetcher: async () => new Response('not an image') }).catch(e => e)
    expect(err).toBeInstanceOf(ImageFetchError)
    expect(err.status).toBe(502)
    expect((await readdir(dir, { recursive: true })).filter(n => n.endsWith('.webp'))).toEqual([])
  })

  it('rejects keys that could escape the directory', async () => {
    await expect(getCachedImage({ dir, key: 'jellyfin/../x', fetcher: () => ok() })).rejects.toThrow()
    await expect(getCachedImage({ dir, key: '../a/b', fetcher: () => ok() })).rejects.toThrow()
  })
})

describe('imageErrorStatus', () => {
  it('maps upstream 404 to 404 and everything else to 502', () => {
    expect(imageErrorStatus(new ImageFetchError(404))).toBe(404)
    for (const status of [401, 500, 502, 503, 504]) expect(imageErrorStatus(new ImageFetchError(status))).toBe(502)
  })
})

describe('pruneImageCache', () => {
  const put = async (name: string, bytes: number, ageMin: number) => {
    await mkdir(join(dir, 'jellyfin'), { recursive: true })
    const f = join(dir, 'jellyfin', name)
    await writeFile(f, Buffer.alloc(bytes))
    const t = new Date(Date.now() - ageMin * 60_000)
    await utimes(f, t, t)
    return f
  }

  it('prune removes oldest files first until under the cap', async () => {
    await put('old.webp', 400, 300)
    await put('mid.webp', 400, 200)
    await put('new.webp', 400, 100)
    const res = await pruneImageCache(dir, 900)
    expect(res).toEqual({ removed: 1, bytes: 800 })
    expect((await readdir(join(dir, 'jellyfin'))).sort()).toEqual(['mid.webp', 'new.webp'])
  })

  it('keeps recent temp files and deletes stale ones', async () => {
    await put('a.webp', 100, 10)
    await put('fresh.tmp', 100, 5)
    await put('stale.tmp', 100, 120)
    await pruneImageCache(dir, 10_000)
    expect((await readdir(join(dir, 'jellyfin'))).sort()).toEqual(['a.webp', 'fresh.tmp'])
  })

  it('does nothing when the directory does not exist', async () => {
    expect(await pruneImageCache(join(dir, 'missing'))).toEqual({ removed: 0, bytes: 0 })
  })
})

describe('imageFetcher', () => {
  it('spotify-artist uses the snapshot image on a Spotify CDN host', async () => {
    const db = await createTestDb()
    await putSnapshot(db, { source: 'spotify', kind: 'artist:a1', takenOn: '2026-11-01', data: { image: 'https://i.scdn.co/image/xyz' } })
    const seen: string[] = []
    const f = await imageFetcher(db, 'spotify-artist', 'a1', (async (u: string) => { seen.push(u); return new Response('x') }) as unknown as typeof fetch)
    await f()
    expect(seen).toEqual(['https://i.scdn.co/image/xyz'])
  })

  it('spotify-artist falls back to the artist\'s entry in a saved top list', async () => {
    const db = await createTestDb()
    await putSnapshot(db, { source: 'spotify', kind: 'top-artists:short_term', takenOn: '2026-11-01', data: [{ id: 'top1', name: 'Mumford & Sons', image: 'https://i.scdn.co/image/top1' }] })
    const seen: string[] = []
    await (await imageFetcher(db, 'spotify-artist', 'top1', (async (u: string) => { seen.push(u); return new Response('x') }) as unknown as typeof fetch))()
    expect(seen).toEqual(['https://i.scdn.co/image/top1'])
  })

  it('spotify-artist refuses other hosts, missing snapshots and null images with 404', async () => {
    const db = await createTestDb()
    await putSnapshot(db, { source: 'spotify', kind: 'artist:evil', takenOn: '2026-11-01', data: { image: 'https://evil.example/scdn.co' } })
    await putSnapshot(db, { source: 'spotify', kind: 'artist:http', takenOn: '2026-11-01', data: { image: 'http://i.scdn.co/x' } })
    await putSnapshot(db, { source: 'spotify', kind: 'artist:none', takenOn: '2026-11-01', data: { image: null } })
    for (const id of ['evil', 'http', 'none', 'missing']) {
      await expect(imageFetcher(db, 'spotify-artist', id)).rejects.toMatchObject({ status: 404 })
    }
  })

  it('spotify-album also finds the art of the track playing now (no play saved yet)', async () => {
    const db = await createTestDb()
    await setSetting(db, 'spotify.now', { at: '2026-11-21T18:00:00Z', sample: { art: { albumId: 'NEW1', albumImage: 'https://i.scdn.co/image/new1', artistIds: [], context: null } } })
    const seen: string[] = []
    await (await imageFetcher(db, 'spotify-album', 'NEW1', (async (u: string) => { seen.push(u); return new Response('x') }) as unknown as typeof fetch))()
    expect(seen).toEqual(['https://i.scdn.co/image/new1'])
    await expect(imageFetcher(db, 'spotify-album', 'OTHER')).rejects.toMatchObject({ status: 404 })
  })

  it('spotify-album finds the art on a play of that album; spotify-playlist reads the playlists snapshot', async () => {
    const db = await createTestDb()
    await upsertEvents(db, [{
      source: 'spotify', kind: 'play', startAt: new Date('2026-11-10T09:00:00Z'), endAt: new Date('2026-11-10T09:03:00Z'), externalId: 'p1',
      data: { uri: 'spotify:track:t', albumId: 'AL1', albumImage: 'https://i.scdn.co/image/album1' },
    }])
    await putSnapshot(db, { source: 'spotify', kind: 'playlists', takenOn: '2026-11-01', data: [
      { id: 'PL1', image: 'https://mosaic.scdn.co/640/abc' }, { id: 'PL2', image: 'https://evil.example/x' },
    ] })
    const seen: string[] = []
    const fetchFn = (async (u: string) => { seen.push(u); return new Response('x') }) as unknown as typeof fetch
    await (await imageFetcher(db, 'spotify-album', 'AL1', fetchFn))()
    await (await imageFetcher(db, 'spotify-playlist', 'PL1', fetchFn))()
    expect(seen).toEqual(['https://i.scdn.co/image/album1', 'https://mosaic.scdn.co/640/abc'])
    for (const [kind, id] of [['spotify-album', 'nope'], ['spotify-playlist', 'PL2'], ['spotify-playlist', 'nope']] as const) {
      await expect(imageFetcher(db, kind, id)).rejects.toMatchObject({ status: 404 })
    }
  })

  it('jellyfin-series asks for the series poster and falls back to an episode of it', async () => {
    const db = await createTestDb()
    await setSourceConfig(db, 'jellyfin', { baseUrl: 'http://jf', apiKey: 'KEY', userId: 'u' })
    await upsertEvents(db, [{ source: 'jellyfin', kind: 'watch', startAt: new Date('2026-11-10T18:00:00Z'), externalId: 'pr:1', data: { itemId: 'ep9', seriesId: 'S1' } }])
    const seen: string[] = []
    const fetchFn = (async (u: string) => { seen.push(u); return new Response('x', { status: u.includes('/Items/S1/') ? 404 : 200 }) }) as unknown as typeof fetch
    const res = await (await imageFetcher(db, 'jellyfin-series', 'S1', fetchFn))()
    expect(res.status).toBe(200)
    expect(seen).toEqual(['http://jf/Items/S1/Images/Primary?maxWidth=512', 'http://jf/Items/ep9/Images/Primary?maxWidth=512'])
  })

  it('kavita-series uses the API key in the query; openlibrary asks the cover host for a real cover only', async () => {
    const db = await createTestDb()
    await setSourceConfig(db, 'kavita', { baseUrl: 'http://kv/', apiKey: 'KEY12345' })
    const seen: { url: string; init?: RequestInit }[] = []
    const fetchFn = (async (url: string, init?: RequestInit) => { seen.push({ url, init }); return new Response('x') }) as unknown as typeof fetch
    await (await imageFetcher(db, 'kavita-series', '7', fetchFn))()
    await (await imageFetcher(db, 'openlibrary', '12539702', fetchFn))()
    expect(seen.map(c => c.url)).toEqual(['http://kv/api/image/series-cover?seriesId=7&apiKey=KEY12345', 'https://covers.openlibrary.org/b/id/12539702-L.jpg?default=false'])
    expect((seen[1]!.init!.headers as Record<string, string>)['User-Agent']).toBe('PersonalDashboard/1.0')
    await expect(imageFetcher(db, 'kavita-series', 'abc')).rejects.toMatchObject({ status: 404 })
    await expect(imageFetcher(db, 'openlibrary', 'abc')).rejects.toMatchObject({ status: 404 })
  })

  it('kavita-volume asks for the volume cover with the API key in the query', async () => {
    const db = await createTestDb()
    await setSourceConfig(db, 'kavita', { baseUrl: 'http://kv/', apiKey: 'KEY12345' })
    const seen: string[] = []
    const fetchFn = (async (url: string) => { seen.push(url); return new Response('x') }) as unknown as typeof fetch
    await (await imageFetcher(db, 'kavita-volume', '20', fetchFn))()
    expect(seen).toEqual(['http://kv/api/image/volume-cover?volumeId=20&apiKey=KEY12345'])
    await expect(imageFetcher(db, 'kavita-volume', '../x')).rejects.toMatchObject({ status: 404 })
  })

  it('book-file reads a Notion cover from the imports folder and sniffs its type', async () => {
    const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const { tmpdir } = await import('node:os')
    const dir = mkdtempSync(join(tmpdir(), 'imports-'))
    mkdirSync(join(dir, 'notion', 'covers'), { recursive: true })
    writeFileSync(join(dir, 'notion', 'covers', 'notion-abc'), Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3]))
    writeFileSync(join(dir, 'notion', 'covers', 'notion-txt'), 'hello, not an image')
    const prev = process.env.IMPORT_DIR
    process.env.IMPORT_DIR = dir
    try {
      const db = await createTestDb()
      const res = await (await imageFetcher(db, 'book-file', 'notion-abc'))()
      expect(res.status).toBe(200)
      expect(res.headers.get('content-type')).toBe('image/jpeg')
      await expect(imageFetcher(db, 'book-file', 'notion-txt').then(f => f())).rejects.toMatchObject({ status: 404 })
      await expect(imageFetcher(db, 'book-file', 'missing').then(f => f())).rejects.toMatchObject({ status: 404 })
    } finally {
      if (prev === undefined) delete process.env.IMPORT_DIR
      else process.env.IMPORT_DIR = prev
    }
  })

  it('youtube-thumb asks i.ytimg.com for the medium thumbnail; ids may hold _ and -', async () => {
    const db = await createTestDb()
    const seen: string[] = []
    const fetchFn = (async (url: string) => { seen.push(url); return new Response('x') }) as unknown as typeof fetch
    expect(IMAGE_ID.test('a_b-c123456')).toBe(true)
    await (await imageFetcher(db, 'youtube-thumb', 'a_b-c123456', fetchFn))()
    expect(seen).toEqual(['https://i.ytimg.com/vi/a_b-c123456/mqdefault.jpg'])
    await expect(imageFetcher(db, 'youtube-thumb', 'short')).rejects.toMatchObject({ status: 404 })
  })

  it('jellyfin sends the API key and asks for 512 px', async () => {
    const db = await createTestDb()
    await setSourceConfig(db, 'jellyfin', { baseUrl: 'http://jf:8096/', apiKey: 'KEY', userId: 'u' })
    const calls: { url: string; init?: RequestInit }[] = []
    const f = await imageFetcher(db, 'jellyfin', 'item1', (async (url: string, init?: RequestInit) => { calls.push({ url, init }); return new Response('x') }) as unknown as typeof fetch)
    await f()
    expect(calls[0].url).toBe('http://jf:8096/Items/item1/Images/Primary?maxWidth=512')
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe('MediaBrowser Token="KEY"')
  })

  it('missing source config is a 404', async () => {
    const db = await createTestDb()
    await expect(imageFetcher(db, 'jellyfin', 'x')).rejects.toMatchObject({ status: 404 })
    await expect(imageFetcher(db, 'immich-person', 'x')).rejects.toMatchObject({ status: 404 })
  })

  it('immich-person fetches the person thumbnail', async () => {
    const db = await createTestDb()
    await setSourceConfig(db, 'immich', { baseUrl: 'http://im:2283', apiKey: 'K' })
    const seen: string[] = []
    const f = await imageFetcher(db, 'immich-person', 'p1', (async (u: string) => { seen.push(u); return new Response('x') }) as unknown as typeof fetch)
    await f()
    expect(seen).toEqual(['http://im:2283/api/people/p1/thumbnail'])
  })
})

describe('google-contact images', () => {
  it('fetches the contact\'s own photo from Google, and nothing else', async () => {
    const { createTestDb } = await import('../helpers/db')
    const { storeContacts } = await import('../../server/sources/google/contactsJob')
    const db = await createTestDb()
    await storeContacts(db, [
      { resourceName: 'people/c1', etag: 'e', photos: [{ url: 'https://lh3.googleusercontent.com/contact/abc' }] },
      { resourceName: 'people/c2', etag: 'e', photos: [{ url: 'https://lh3.googleusercontent.com/contact/def', default: true }] },
      { resourceName: 'people/c3', etag: 'e', photos: [{ url: 'https://evil.example.com/x.jpg' }] },
    ])
    const seen: string[] = []
    const f = (async (u: string) => { seen.push(u); return new Response('x') }) as unknown as typeof fetch
    await (await imageFetcher(db, 'google-contact', 'c1', f))()
    expect(seen).toEqual(['https://lh3.googleusercontent.com/contact/abc'])
    await expect(imageFetcher(db, 'google-contact', 'c2', f)).rejects.toMatchObject({ status: 404 })
    await expect(imageFetcher(db, 'google-contact', 'nobody', f)).rejects.toMatchObject({ status: 404 })
    await expect(imageFetcher(db, 'google-contact', 'c3', f)).rejects.toMatchObject({ status: 404 })
    expect(seen).toHaveLength(1)
  })
})
