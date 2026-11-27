import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { requiresAuth } from '../../../server/auth/public'
import { allowedKavitaCall, proxyKavita } from '../../../server/sources/kavita/proxy'

const FIXTURES = join(__dirname, '../../fixtures/kavita')
let n = 0
/** A fresh Kavita address per test: the client keeps its login per address and key for the life of the process. */
const cfgFor = () => ({ baseUrl: `http://kv${++n}:5000`, apiKey: 'KAVITA_KEY' })

type Seen = { method: string; url: string; headers: Headers; body?: string }
/** A fake Kavita: logs in, records every request, and answers from `answer`. */
function kavita(answer: (url: URL, seen: Seen) => Response) {
  const seen: Seen[] = []
  let logins = 0
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const s: Seen = { method: init?.method ?? 'GET', url: String(input), headers: new Headers(init?.headers), body: init?.body as string | undefined }
    if (url.pathname === '/api/Plugin/authenticate') return Response.json({ token: `jwt${logins++}` })
    seen.push(s)
    return answer(url, s)
  }) as typeof fetch
  return { fn, seen }
}
const req = (method: string, path: string, query = '', body?: unknown) => ({ method, path, query, body, userAgent: 'Hearth/1.4 (Android)' })
const text = async (b: ReadableStream<Uint8Array> | string | null) => typeof b === 'string' ? b : await new Response(b).text()

describe('allowedKavitaCall', () => {
  test.each([
    ['GET', '/api/Book/12/book-info'], ['GET', '/api/Book/12/book-page'], ['GET', '/api/Book/12/book-resources'], ['GET', '/api/book/12/chapters'],
    ['GET', '/api/Reader/get-progress'], ['GET', '/api/Reader/continue-point'], ['GET', '/api/Reader/chapter-info'], ['GET', '/api/Reader/pdf'],
    ['POST', '/api/Reader/progress'], ['GET', '/api/Series/volumes'],
    ['GET', '/api/image/series-cover'], ['GET', '/api/image/volume-cover'], ['GET', '/api/Image/chapter-cover'],
    ['GET', '/api/Annotation/all'], ['POST', '/api/Annotation/create'], ['POST', '/api/Annotation/update'], ['DELETE', '/api/Annotation'],
  ])('allows %s %s', (method, path) => {
    expect(allowedKavitaCall(method, path)).toBe(true)
  })

  test.each([
    ['POST', '/api/Account/login'], ['POST', '/api/Plugin/authenticate'], ['POST', '/api/Library/scan'], ['POST', '/api/Reader/mark-read'],
    ['GET', '/api/Reader/progress'], ['POST', '/api/Book/12/book-page'], ['DELETE', '/api/Annotation/all'],
    ['GET', '/api/Book/12/../../Account/login'], ['GET', '/api/Book/abc/book-page'], ['GET', '/api/Annotation/all-for-series'],
    ['GET', '/api/Users/get-preferences'], ['GET', ''], ['GET', '/api/Series/volumes/'],
  ])('refuses %s %s', (method, path) => {
    expect(allowedKavitaCall(method, path)).toBe(false)
  })
})

test('/api/kavita/... needs a device token or a session', () => {
  expect(requiresAuth('/api/kavita/api/Book/1/book-page')).toBe(true)
  expect(requiresAuth('/API/Kavita/api/Book/1/book-page')).toBe(true)
})

test('book-page keeps its query, its type and its HTML, with resource links rewritten and no key', async () => {
  const html = readFileSync(join(FIXTURES, 'book-page-cover.html'), 'utf8')
  expect(html).toContain('apiKey=KAVITA_KEY')
  const k = kavita(() => new Response(html, { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } }))
  const r = await proxyKavita(cfgFor(), req('GET', '/api/Book/20/book-page', 'page=3'), k.fn)
  expect(k.seen[0]!.url).toMatch(/\/api\/Book\/20\/book-page\?page=3$/)
  expect(k.seen[0]!.headers.get('authorization')).toBe('Bearer jwt0')
  expect(k.seen[0]!.headers.get('user-agent')).toBe('Hearth/1.4 (Android)')
  expect(r.status).toBe(200)
  expect(r.headers['Content-Type']).toBe('text/plain; charset=utf-8')
  const body = await text(r.body)
  expect(body).not.toContain('KAVITA_KEY')
  expect(body).not.toContain('192.168.1.10')
  expect(body).toContain('xlink:href="/api/kavita/api/Book/20/book-resources?file=cover.jpeg"')
  // Everything else is untouched.
  expect(body.replace(/xlink:href="[^"]*"/, '')).toBe(html.replace(/xlink:href="[^"]*"/, ''))
})

test('POST progress forwards the JSON body', async () => {
  const k = kavita(() => new Response(null, { status: 200 }))
  const dto = { volumeId: 20, chapterId: 20, pageNum: 3, seriesId: 1, libraryId: 1, bookScrollId: '//body/div[1]/p[3]' }
  const r = await proxyKavita(cfgFor(), req('POST', '/api/Reader/progress', '', dto), k.fn)
  expect(r.status).toBe(200)
  expect(k.seen[0]!.method).toBe('POST')
  expect(k.seen[0]!.headers.get('content-type')).toBe('application/json')
  expect(JSON.parse(k.seen[0]!.body!)).toEqual(dto)
})

test('a 401 from Kavita logs in again once, then succeeds', async () => {
  let calls = 0
  const k = kavita(() => ++calls === 1 ? new Response('expired', { status: 401 }) : Response.json({ pageNum: 4 }))
  const r = await proxyKavita(cfgFor(), req('GET', '/api/Reader/get-progress', 'chapterId=20'), k.fn)
  expect(r.status).toBe(200)
  expect(JSON.parse(await text(r.body))).toEqual({ pageNum: 4 })
  expect(k.seen[1]!.headers.get('authorization')).toBe('Bearer jwt1')
})

test('a binary resource comes back byte for byte', async () => {
  const bytes = new Uint8Array(4096).map((_, i) => (i * 37) % 256)
  const k = kavita(() => new Response(bytes, { status: 200, headers: { 'content-type': 'image/jpeg', 'content-length': '4096' } }))
  const r = await proxyKavita(cfgFor(), req('GET', '/api/Book/20/book-resources', 'file=OEBPS%2Fimages%2Fa.jpg'), k.fn)
  expect(k.seen[0]!.url).toContain('file=OEBPS%2Fimages%2Fa.jpg')
  expect(r.headers['Content-Type']).toBe('image/jpeg')
  expect(new Uint8Array(await new Response(r.body).arrayBuffer())).toEqual(bytes)
})

test('pdf and images get the key from the server; a key sent by Hearth is dropped elsewhere', async () => {
  const k = kavita(() => new Response(new Uint8Array([1, 2]), { status: 200, headers: { 'content-type': 'application/pdf' } }))
  const cfg = cfgFor()
  await proxyKavita(cfg, req('GET', '/api/Reader/pdf', 'chapterId=64&apiKey=evil'), k.fn)
  await proxyKavita(cfg, req('GET', '/api/image/series-cover', 'seriesId=1'), k.fn)
  await proxyKavita(cfg, req('GET', '/api/Reader/chapter-info', 'chapterId=20&apiKey=evil'), k.fn)
  const q = (i: number) => new URL(k.seen[i]!.url).searchParams
  expect(q(0).getAll('apiKey')).toEqual(['KAVITA_KEY'])
  expect(q(1).getAll('apiKey')).toEqual(['KAVITA_KEY'])
  expect(q(2).has('apiKey')).toBe(false)
})

test('Kavita errors pass through; not set up → 503; not allowed → 404; Kavita down → 502', async () => {
  const k = kavita(() => Response.json({ title: 'bad' }, { status: 400 }))
  expect((await proxyKavita(cfgFor(), req('POST', '/api/Annotation/create', '', {}), k.fn)).status).toBe(400)
  await expect(proxyKavita(null, req('GET', '/api/Book/1/book-info'), k.fn)).rejects.toMatchObject({ statusCode: 503, statusMessage: 'Kavita is not set up' })
  await expect(proxyKavita({ baseUrl: 'http://kv', apiKey: '' }, req('GET', '/api/Book/1/book-info'), k.fn)).rejects.toMatchObject({ statusCode: 503 })
  await expect(proxyKavita(cfgFor(), req('POST', '/api/Library/scan'), k.fn)).rejects.toMatchObject({ statusCode: 404 })
  const down = (async () => { throw new TypeError('fetch failed') }) as unknown as typeof fetch
  await expect(proxyKavita(cfgFor(), req('GET', '/api/Book/1/book-info'), down)).rejects.toMatchObject({ statusCode: 502 })
})

test('files from inside a book are never run as a page of the dashboard', async () => {
  const k = kavita(() => new Response('<svg onload="alert(1)"/>', { status: 200, headers: { 'content-type': 'image/svg+xml' } }))
  const r = await proxyKavita(cfgFor(), req('GET', '/api/Book/20/book-resources', 'file=x.svg'), k.fn)
  expect(r.headers['X-Content-Type-Options']).toBe('nosniff')
  expect(r.headers['Content-Security-Policy']).toBe('sandbox')
})
