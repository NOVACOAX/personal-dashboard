import { HttpError } from '../../lib/http'
import { JournalCipher, parseApiKey, unwrapKeyJournalKey } from './crypto'

/** Setting `source.chirp`: the user's Chirp Journal server on the home network and an API key made on its web page. */
export type ChirpConfig = { baseUrl: string; apiKey: string }

/** One stored record as `GET /v1/records` lists it: `data` is sealed (see JournalCipher). */
export type ChirpRecord = { id: string; updatedAt: number; data: string }

/** A non-2xx answer from Chirp, with its error code (`cursor_expired`, `unauthorized`, `locked`, …). */
export class ChirpError extends HttpError {
  constructor(status: number, public code: string, message: string) {
    super(status, message)
  }
}

const TIMEOUT_MS = 30_000

/** Chirp's HTTP API (its openapi.yaml), with the API key's bearer part only: the unlock part never leaves here. */
export function chirpClient(cfg: ChirpConfig, fetchFn: typeof fetch = fetch) {
  const base = cfg.baseUrl.replace(/\/$/, '')
  const { bearer } = parseApiKey(cfg.apiKey)

  async function send(method: string, path: string, opts: { json?: unknown; body?: Buffer; headers?: Record<string, string>; ok?: number[] } = {}) {
    const headers: Record<string, string> = { authorization: `Bearer ${bearer}`, ...opts.headers }
    let body: BodyInit | undefined
    if (opts.json !== undefined) {
      headers['content-type'] = 'application/json'
      body = JSON.stringify(opts.json)
    } else if (opts.body) {
      body = new Uint8Array(opts.body)
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(new Error(`timed out after ${TIMEOUT_MS} ms: ${path}`)), TIMEOUT_MS)
    try {
      const res = await fetchFn(`${base}${path}`, { method, headers, body, signal: controller.signal })
      if (!(opts.ok ?? [200, 201, 204]).includes(res.status)) throw await chirpError(res)
      return res
    } catch (err) {
      if (controller.signal.aborted) throw controller.signal.reason
      throw err
    } finally {
      clearTimeout(timer)
    }
  }

  const json = async <T>(res: Response) => (await res.json()) as T

  return {
    /** The key's scopes and its wrapped copy of the journal key. */
    async keysSelf(): Promise<{ scopes: string[]; wrappedKey: string }> {
      const r = await json<{ scopes?: unknown; wrappedKey?: unknown }>(await send('GET', '/v1/keys/self'))
      return {
        scopes: Array.isArray(r.scopes) ? r.scopes.filter((s): s is string => typeof s === 'string') : [],
        wrappedKey: typeof r.wrappedKey === 'string' ? r.wrappedKey : '',
      }
    },
    /** One page of records changed since [since] (every record without it), oldest change first. */
    async listRecords(since?: string): Promise<{ records: ChirpRecord[]; cursor?: string; more: boolean }> {
      const q = since === undefined ? '' : `?since=${encodeURIComponent(since)}`
      const r = await json<{ records?: ChirpRecord[]; cursor?: string; more?: boolean }>(await send('GET', `/v1/records${q}`))
      return { records: r.records ?? [], cursor: r.cursor, more: r.more === true }
    },
    /** Stores a record unless Chirp holds a newer one (`stored: false`). Book entries are never vault-locked. */
    async putRecord(id: string, updatedAt: number, data: string): Promise<{ stored: boolean }> {
      const r = await json<{ stored?: boolean }>(await send('PUT', `/v1/records/${id}`, { json: { updatedAt, data, locked: false } }))
      return { stored: r.stored !== false }
    },
    async hasMedia(id: string): Promise<boolean> {
      return (await send('HEAD', `/v1/media/${id}`, { ok: [200, 404] })).status === 200
    },
    /** Uploads an encrypted file; an id that exists is a no-op on the server. */
    async putMedia(id: string, body: Buffer, meta: string): Promise<void> {
      await send('PUT', `/v1/media/${id}`, { body, headers: { 'content-type': 'application/octet-stream', 'x-chirp-meta': meta }, ok: [200, 201] })
    },
  }
}

export type ChirpClient = ReturnType<typeof chirpClient>

async function chirpError(res: Response): Promise<ChirpError> {
  const text = await res.text().catch(() => '')
  try {
    const body = JSON.parse(text) as { error?: unknown; message?: unknown }
    if (typeof body.error === 'string') return new ChirpError(res.status, body.error, typeof body.message === 'string' ? body.message : body.error)
  } catch { /* not JSON: probably not a Chirp server */ }
  return new ChirpError(res.status, `http_${res.status}`, `the server answered HTTP ${res.status}`)
}

/** The scopes the dashboard's key must have, and the one it must not (vault entries stay on the phones). */
export const CHIRP_SCOPES = ['records:read', 'records:write', 'media:write'] as const
export const CHIRP_FORBIDDEN_SCOPE = 'records:read-locked'

/** A client and the journal's cipher: the key's journal key is unwrapped once per job run. */
export async function openChirp(cfg: ChirpConfig, fetchFn: typeof fetch = fetch): Promise<{ client: ChirpClient; cipher: JournalCipher; scopes: string[] }> {
  const client = chirpClient(cfg, fetchFn)
  const self = await client.keysSelf()
  let journalKey: Buffer
  try {
    journalKey = unwrapKeyJournalKey(parseApiKey(cfg.apiKey).unlock, self.wrappedKey)
  } catch {
    throw new Error("this key's last part doesn't open the journal; copy the whole key again")
  }
  return { client, cipher: JournalCipher.from(journalKey), scopes: self.scopes }
}

/** Settings' check before saving a key: it opens the journal and has exactly the scopes the dashboard needs. */
export async function checkChirp(cfg: ChirpConfig, fetchFn: typeof fetch): Promise<void> {
  const { scopes } = await openChirp(cfg, fetchFn)
  if (scopes.includes(CHIRP_FORBIDDEN_SCOPE)) throw new Error('remove records:read-locked from this key')
  if (!CHIRP_SCOPES.every(s => scopes.includes(s))) throw new Error('needs records:read, records:write and media:write')
}
