import { type KavitaConfig, kavitaClient } from './client'

// Hearth's reader reaches Kavita only through here (`/api/kavita/<Kavita path>`), with its device token. The dashboard
// adds its own Kavita login, so no phone holds a Kavita key. Only the reader's calls are let through.

/** An HTTP failure for the route to pass on (h3 isn't importable outside Nitro, so the route converts it). */
export class KavitaProxyError extends Error {
  constructor(public statusCode: number, public statusMessage: string) { super(statusMessage) }
}

const ALLOWED: [method: string, path: RegExp][] = [
  ['GET', /^\/api\/book\/\d+\/(book-info|book-page|book-resources|chapters)$/],
  ['GET', /^\/api\/reader\/(get-progress|continue-point|chapter-info|pdf)$/],
  ['POST', /^\/api\/reader\/progress$/],
  ['GET', /^\/api\/series\/volumes$/],
  ['GET', /^\/api\/image\/(series-cover|volume-cover|chapter-cover)$/],
  ['GET', /^\/api\/annotation\/all$/],
  ['POST', /^\/api\/annotation\/(create|update)$/],
  ['DELETE', /^\/api\/annotation$/],
]
/** Kavita wants its API key in the query for these (a JWT isn't enough). */
const NEEDS_KEY = /^\/api\/(reader\/pdf|image\/)/
/** Response headers passed on to Hearth. */
const PASSED = ['Content-Type', 'Content-Length', 'Content-Disposition', 'Last-Modified', 'ETag']

/** The allow-list: the reader's calls and nothing else. Paths are compared without case, as Kavita routes them. */
export function allowedKavitaCall(method: string, path: string): boolean {
  const p = path.toLowerCase()
  return ALLOWED.some(([m, re]) => m === method.toUpperCase() && re.test(p))
}

/**
 * Kavita writes every picture and stylesheet link in a book page as
 * `//<its host>/api/book/<id>/book-resources?apiKey=<key>&file=<file>`. Hearth gets them through the pass-through
 * instead, with no key and no Kavita address.
 */
export function rewriteBookPage(html: string, apiKey: string): string {
  const out = html.replace(
    /(?:https?:)?\/\/[^"'\s()]+?\/api\/book\/(\d+)\/book-resources\?apiKey=[^&"'\s()]*&(?:amp;)?file=/gi,
    (_m, id: string) => `/api/kavita/api/Book/${id}/book-resources?file=`,
  )
  // Belt and braces: the key never leaves, whatever form a link took.
  return apiKey ? out.split(apiKey).join('') : out
}

export type KavitaRequest = { method: string; path: string; query: string; body?: unknown; userAgent?: string }
export type KavitaAnswer = { status: number; headers: Record<string, string>; body: ReadableStream<Uint8Array> | string | null }

export async function proxyKavita(cfg: KavitaConfig | null, req: KavitaRequest, fetchFn: typeof fetch): Promise<KavitaAnswer> {
  if (!cfg?.apiKey || !cfg.baseUrl) throw new KavitaProxyError(503, 'Kavita is not set up')
  const method = req.method.toUpperCase()
  if (!allowedKavitaCall(method, req.path)) throw new KavitaProxyError(404, 'Not a reader call')

  const query = new URLSearchParams(req.query)
  query.delete('apiKey')
  query.delete('apikey')
  if (NEEDS_KEY.test(req.path.toLowerCase())) query.set('apiKey', cfg.apiKey)
  const qs = query.toString()

  // Only the wait for Kavita's answer is limited; a big PDF then streams as long as it takes.
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('timed out after 30000 ms')), 30_000)
  let res: Response
  try {
    res = await kavitaClient(cfg, fetchFn).raw(method, req.path + (qs ? `?${qs}` : ''), {
      body: req.body === undefined || method === 'GET' || method === 'DELETE' ? undefined : JSON.stringify(req.body),
      headers: req.userAgent ? { 'User-Agent': req.userAgent } : {},
      signal: controller.signal,
    })
  } catch (e) {
    throw new KavitaProxyError(502, `Kavita can't be reached: ${(e as Error).message}`)
  } finally {
    clearTimeout(timer)
  }

  // A book's files (SVG, HTML) come from the dashboard's address: never sniffed or run as one of its pages.
  const headers: Record<string, string> = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': 'sandbox' }
  for (const h of PASSED) {
    const v = res.headers.get(h)
    if (v) headers[h] = v
  }
  if (/\/book-page$/i.test(req.path) && res.ok) {
    delete headers['Content-Length']
    return { status: res.status, headers, body: rewriteBookPage(await res.text(), cfg.apiKey) }
  }
  return { status: res.status, headers, body: res.body }
}
