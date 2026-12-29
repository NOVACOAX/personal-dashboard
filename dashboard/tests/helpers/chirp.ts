import { JournalCipher } from '../../server/sources/chirp/crypto'
import vectors from '../fixtures/chirp/vectors.json'

// An in-memory Chirp Journal server for tests, with the made-up journal key from the crypto vectors.
// It keeps records and media like the real one (store.dart): a put is stored when its updatedAt is >= the
// stored one; GET /v1/records lists changes since a cursor, oldest first.

export const CHIRP_KEY = `cjk_k1.authpart.${vectors.unlockSecret}`
export const CHIRP_CFG = { baseUrl: 'http://chirp.test:8795', apiKey: CHIRP_KEY }
export const chirpCipher = JournalCipher.from(Buffer.from(vectors.journalKey, 'base64'))

type Stored = { id: string; updatedAt: number; data: string; seq: number }

export function fakeChirp(opts: { scopes?: string[]; pageSize?: number } = {}) {
  const records = new Map<string, Stored>()
  const media = new Map<string, { body: Buffer; meta: string }>()
  const log: { method: string; path: string }[] = []
  let seq = 0
  let epoch = 1
  /** Set to make every request answer this status (401 for a deleted key, 503 for a server that's down). */
  const fail: { status: number | null; paths: RegExp | null } = { status: null, paths: null }
  /** Set to store the next record put and then lose the answer (a timeout, a dropped connection, a restart). */
  const lose = { nextPut: false }
  /** Records in the vault: like the real server, a key without records:read-locked never lists them and may not change them. */
  const locked = new Set<string>()

  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

  /** Puts a record as a phone would, sealing [payload] with the journal's cipher. */
  function putEntry(payload: { entry: { id: string } } & Record<string, unknown>, updatedAt: number) {
    const id = chirpCipher.recordId(payload.entry.id)
    const prev = records.get(id)
    if (prev && prev.updatedAt > updatedAt) return false
    records.set(id, { id, updatedAt, data: chirpCipher.sealRecord(id, Buffer.from(JSON.stringify(payload))), seq: ++seq })
    return true
  }

  /** Puts a non-entry record (let-go, badges) under its own id. */
  function putOther(name: string, payload: unknown, updatedAt: number) {
    const id = chirpCipher.recordId(name)
    records.set(id, { id, updatedAt, data: chirpCipher.sealRecord(id, Buffer.from(JSON.stringify(payload))), seq: ++seq })
  }

  /** The decrypted payload stored for entry [entryId], or null. */
  function entryPayload(entryId: string): { format: number; entry: Record<string, unknown>; media: Record<string, string> } | null {
    const r = records.get(chirpCipher.recordId(entryId))
    return r ? JSON.parse(chirpCipher.openRecord(r.id, r.data).toString('utf8')) : null
  }

  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    const method = init?.method ?? 'GET'
    log.push({ method, path: `${url.pathname}${url.search}` })
    const auth = new Headers(init?.headers).get('authorization')
    if (auth !== 'Bearer cjk_k1.authpart') return json(401, { error: 'unauthorized', message: 'Send an API key.' })
    if (fail.status && (!fail.paths || fail.paths.test(url.pathname))) return json(fail.status, { error: 'down', message: 'Server down.' })
    const path = url.pathname

    if (path === '/v1/keys/self') return json(200, { id: 'k1', name: 'Dashboard', scopes: opts.scopes ?? ['media:write', 'records:read', 'records:write'], wrappedKey: vectors.wrappedKey })
    if (path === '/v1/records' && method === 'GET') {
      // Cursors are `<epoch>:<seq>`; a restore (expireCursors) starts a new epoch.
      const since = url.searchParams.get('since')
      const [e, n] = (since ?? `${epoch}:0`).split(':')
      if (Number(e) !== epoch) return json(410, { error: 'cursor_expired', message: 'List again.' })
      const from = Number(n)
      const changed = [...records.values()].filter(r => r.seq > from && !locked.has(r.id)).sort((a, b) => a.seq - b.seq)
      const page = changed.slice(0, opts.pageSize ?? 500)
      const cursor = `${epoch}:${page.length ? page[page.length - 1]!.seq : Math.max(from, seq)}`
      return json(200, { records: page.map(({ id, updatedAt, data }) => ({ id, updatedAt, data })), cursor, more: page.length < changed.length })
    }
    const rec = /^\/v1\/records\/([^/]+)$/.exec(path)
    if (rec && method === 'PUT') {
      if (locked.has(rec[1]!)) return json(403, { error: 'locked', message: 'This API key may not change that entry.' })
      const body = JSON.parse(String(init?.body)) as { updatedAt: number; data: string }
      const prev = records.get(rec[1]!)
      if (prev && prev.updatedAt > body.updatedAt) return json(200, { stored: false })
      records.set(rec[1]!, { id: rec[1]!, updatedAt: body.updatedAt, data: body.data, seq: ++seq })
      if (lose.nextPut) {
        lose.nextPut = false
        throw new TypeError('fetch failed')
      }
      return json(200, { stored: true })
    }
    if (rec && method === 'DELETE') {
      records.delete(rec[1]!)
      return new Response(null, { status: 204 })
    }
    const med = /^\/v1\/media\/([^/]+)$/.exec(path)
    if (med && method === 'HEAD') return new Response(null, { status: media.has(med[1]!) ? 200 : 404 })
    if (med && method === 'PUT') {
      if (media.has(med[1]!)) return new Response(null, { status: 200 })
      const body = Buffer.from(init?.body as Uint8Array)
      media.set(med[1]!, { body, meta: new Headers(init?.headers).get('x-chirp-meta') ?? '' })
      return new Response(null, { status: 201 })
    }
    return json(404, { error: 'not_found', message: 'No such thing.' })
  }) as typeof fetch

  return {
    fetch: fetchFn,
    records,
    media,
    log,
    fail,
    putEntry,
    putOther,
    entryPayload,
    lose,
    /** Moves an entry into the vault, as the phone does: a new version, locked. */
    lock(entryId: string) {
      const id = chirpCipher.recordId(entryId)
      const r = records.get(id)
      if (r) records.set(id, { ...r, updatedAt: r.updatedAt + 1, seq: ++seq })
      locked.add(id)
    },
    /** Like a restore: every cursor handed out so far is now expired. */
    expireCursors() { epoch++ },
  }
}

/** A phone-written entry payload, the shape `SyncRecord.toJson` writes. */
export function phoneEntry(id: string, over: Record<string, unknown> = {}) {
  return {
    format: 2,
    entry: {
      id,
      json: JSON.stringify([{ insert: 'Dinner with Ama\nIt rained all evening.\n' }]),
      images: [], videos: [], audio: [], labels: [],
      latitude: null, longitude: null, address: null,
      timestamp: '2026-12-22T19:30:00.000',
      favorite: false,
      updatedAt: '2026-12-22T19:35:00.000',
      deletedAt: null,
      mood: 4, pinned: false, backgroundId: null, promptId: null, privacyLevel: 0,
      feelings: [], kind: null, people: [], sealed: null, updateDays: [],
      ...over,
    },
    media: {},
  }
}
