import { fakeFetch } from '../../helpers/fetch'
import { ChirpError, chirpClient, openChirp } from '../../../server/sources/chirp/client'
import { SOURCE_CONFIGS } from '../../../server/sources/validate'
import vectors from '../../fixtures/chirp/vectors.json'

// A made-up key whose unlock part opens the vectors' wrapped journal key.
const apiKey = `cjk_k1.authpart.${vectors.unlockSecret}`
const cfg = { baseUrl: 'http://chirp.test:8795', apiKey }
const scopes = ['media:write', 'records:read', 'records:write']
const self = (s = scopes, wrappedKey = vectors.wrappedKey) => ({ '/v1/keys/self': { id: 'k1', name: 'Dashboard', scopes: s, wrappedKey } })
const check = (f: typeof fetch) => SOURCE_CONFIGS.chirp.check(cfg, f)

describe('chirp client', () => {
  it('sends only cjk_<id>.<auth> as the bearer; the unlock part never leaves', async () => {
    const f = fakeFetch(self())
    await chirpClient(cfg, f).keysSelf()
    const auth = new Headers(f.calls[0]!.init?.headers).get('authorization')
    expect(auth).toBe('Bearer cjk_k1.authpart')
    expect(JSON.stringify(f.calls)).not.toContain(vectors.unlockSecret)
  })

  it('opens the journal key once', async () => {
    const f = fakeFetch(self())
    const { cipher } = await openChirp(cfg, f)
    expect(cipher.recordId(vectors.entryId)).toBe(vectors.recordId)
  })

  it('lists records page by page and puts records and media', async () => {
    const f = fakeFetch({
      '/v1/records?since=c1': { records: [{ id: 'r2', updatedAt: 2, data: 'x' }], cursor: 'c2', more: false },
      '/v1/records/r9': { stored: false },
      '/v1/records': { records: [{ id: 'r1', updatedAt: 1, data: 'x' }], cursor: 'c1', more: true },
      '/v1/media/m1': { status: 201 },
    })
    const c = chirpClient(cfg, f)
    expect(await c.listRecords()).toEqual({ records: [{ id: 'r1', updatedAt: 1, data: 'x' }], cursor: 'c1', more: true })
    expect((await c.listRecords('c1')).cursor).toBe('c2')
    expect(await c.putRecord('r9', 5, 'sealed')).toEqual({ stored: false })
    const put = f.calls.find(x => x.url.endsWith('/v1/records/r9'))!
    expect(put.init?.method).toBe('PUT')
    expect(JSON.parse(String(put.init?.body))).toEqual({ updatedAt: 5, data: 'sealed', locked: false })
    await c.putMedia('m1', Buffer.from('abc'), 'meta')
    const media = f.calls.find(x => x.url.endsWith('/v1/media/m1'))!
    expect(new Headers(media.init?.headers).get('x-chirp-meta')).toBe('meta')
    expect(new Headers(media.init?.headers).get('content-type')).toBe('application/octet-stream')
  })

  it('HEAD media: 200 is there, 404 is not', async () => {
    const f = fakeFetch({ '/v1/media/yes': {}, '/v1/media/no': { status: 404 } })
    const c = chirpClient(cfg, f)
    expect(await c.hasMedia('yes')).toBe(true)
    expect(await c.hasMedia('no')).toBe(false)
  })

  it('a non-2xx answer is a ChirpError with its status and code', async () => {
    const f = fakeFetch({ '/v1/records': { status: 410, body: { error: 'cursor_expired', message: 'List again.' } } })
    const err = await chirpClient(cfg, f).listRecords('old').catch(e => e)
    expect(err).toBeInstanceOf(ChirpError)
    expect(err).toMatchObject({ status: 410, code: 'cursor_expired' })
  })
})

describe('SOURCE_CONFIGS.chirp', () => {
  it('accepts a key with the three scopes', async () => {
    await expect(check(fakeFetch(self()))).resolves.toBeUndefined()
  })

  it('refuses a key missing a scope', async () => {
    await expect(check(fakeFetch(self(['records:read', 'records:write'])))).rejects.toThrow('needs records:read, records:write and media:write')
  })

  it('refuses a key that can read locked entries', async () => {
    await expect(check(fakeFetch(self([...scopes, 'records:read-locked'])))).rejects.toThrow('remove records:read-locked from this key')
  })

  it("refuses a key whose unlock part doesn't open the journal key", async () => {
    const other = Buffer.from(vectors.wrappedKey, 'base64')
    other[30] ^= 1
    await expect(check(fakeFetch(self(scopes, other.toString('base64'))))).rejects.toThrow()
  })

  it('validates the key shape', () => {
    expect(SOURCE_CONFIGS.chirp.schema.safeParse(cfg).success).toBe(true)
    expect(SOURCE_CONFIGS.chirp.schema.safeParse({ ...cfg, apiKey: 'cjk_a.b' }).success).toBe(false)
  })
})
