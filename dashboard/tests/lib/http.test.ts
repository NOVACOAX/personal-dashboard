import { createTestDb } from '../helpers/db'
import { fakeFetch } from '../helpers/fetch'
import { HttpError, jsonFetch } from '../../server/lib/http'
import { getSourceConfig, setSourceConfig } from '../../server/lib/sourceConfig'

test('jsonFetch surfaces the server reason', async () => {
  const fetch = fakeFetch({ '/x': { status: 403, body: { message: 'nope' } } })
  await expect(jsonFetch('http://h/x', {}, fetch)).rejects.toThrow('HTTP 403: nope')
  await expect(jsonFetch('http://h/x', {}, fetch)).rejects.toBeInstanceOf(HttpError)
})

test('jsonFetch reads errors arrays and plain text too', async () => {
  await expect(jsonFetch('http://h/a', {}, fakeFetch({ '/a': { status: 400, body: { errors: ['bad', 'worse'] } } }))).rejects.toThrow('HTTP 400: bad; worse')
  const text = (async () => new Response('Service Unavailable', { status: 503 })) as unknown as typeof fetch
  await expect(jsonFetch('http://h/b', {}, text)).rejects.toThrow('HTTP 503: Service Unavailable')
})

test('jsonFetch returns parsed JSON', async () => {
  expect(await jsonFetch<{ a: number }>('http://h/ok', {}, fakeFetch({ '/ok': { a: 1 } }))).toEqual({ a: 1 })
})

test('jsonFetch times out', async () => {
  const never = ((_: unknown, init?: RequestInit) => new Promise((_r, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))
  })) as unknown as typeof fetch
  await expect(jsonFetch('http://h/slow', { timeoutMs: 50 }, never)).rejects.toThrow(/timed out/)
})

test('blank config means not configured', async () => {
  const db = await createTestDb()
  await setSourceConfig(db, 'kavita', { baseUrl: 'http://k', apiKey: 'x' })
  expect(await getSourceConfig(db, 'kavita')).toEqual({ baseUrl: 'http://k', apiKey: 'x' })
  await setSourceConfig(db, 'kavita', null)
  expect(await getSourceConfig(db, 'kavita')).toBeNull()
})
