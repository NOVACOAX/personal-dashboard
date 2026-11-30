import { NtfyError, publish } from '../../server/reminders/ntfy'
import { reminderConfig } from '../../server/reminders/config'

const cfg = { ntfyUrl: 'http://ntfy:80', ntfyToken: 'tok' }
const msg = {
  topic: 'pd-iphone-abc123', title: 'Test reminder', message: 'Sent at 14:05.', priority: 3 as const,
  actions: [{ action: 'http' as const, label: 'It works', url: 'https://dash/api/reminders/act?r=1&a=test&s=x', method: 'POST' as const, clear: true }],
}

test('publish sends JSON with the bearer token', async () => {
  const calls: Array<{ url: string, init: RequestInit }> = []
  const fake = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return new Response(JSON.stringify({ id: 'abc', time: 1, event: 'message', topic: msg.topic }), { status: 200 })
  }) as unknown as typeof fetch
  expect(await publish(cfg, msg, fake)).toEqual({ id: 'abc' })
  expect(calls).toHaveLength(1)
  expect(calls[0]!.url).toBe('http://ntfy:80/')
  expect(calls[0]!.init.method).toBe('POST')
  expect(new Headers(calls[0]!.init.headers).get('Authorization')).toBe('Bearer tok')
  const body = JSON.parse(String(calls[0]!.init.body))
  expect(body).toMatchObject({ topic: msg.topic, title: msg.title, message: msg.message, priority: 3, actions: msg.actions })
})

test('publish throws NtfyError on 403', async () => {
  const fake = (async () => new Response('{"code":40301}', { status: 403 })) as unknown as typeof fetch
  const p = publish(cfg, msg, fake)
  await expect(p).rejects.toBeInstanceOf(NtfyError)
  await expect(p).rejects.toThrow('ntfy answered 403')
})

test('publish throws NtfyError when ntfy is unreachable', async () => {
  const fake = (async () => { throw new TypeError('fetch failed') }) as unknown as typeof fetch
  await expect(publish(cfg, msg, fake)).rejects.toThrow(new NtfyError('ntfy unreachable'))
})

test('publish throws NtfyError on timeout', async () => {
  vi.useFakeTimers()
  try {
    const fake = ((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(init.signal!.reason))
    })) as unknown as typeof fetch
    const p = publish(cfg, msg, fake)
    const check = expect(p).rejects.toThrow(new NtfyError("ntfy didn't answer in 10 s"))
    await vi.advanceTimersByTimeAsync(10_000)
    await check
  } finally {
    vi.useRealTimers()
  }
})

describe('reminderConfig', () => {
  const KEY = Buffer.alloc(32, 7).toString('base64')
  const env = { NTFY_URL: 'http://ntfy:80', NTFY_TOKEN: 'tk_x', REMINDER_KEY: KEY }
  afterEach(() => vi.unstubAllEnvs())
  const stub = (over: Record<string, string | undefined>) => {
    for (const [k, v] of Object.entries({ ...env, ...over })) vi.stubEnv(k, v as string)
  }

  test('is set when all three are present', () => {
    stub({})
    const c = reminderConfig()
    expect(c).toMatchObject({ ntfyUrl: 'http://ntfy:80', ntfyToken: 'tk_x' })
    expect(c!.key.equals(Buffer.alloc(32, 7))).toBe(true)
  })

  test('is null when REMINDER_KEY is missing, empty or shorter than 32 bytes', () => {
    stub({ REMINDER_KEY: undefined }); expect(reminderConfig()).toBeNull()
    stub({ REMINDER_KEY: '' }); expect(reminderConfig()).toBeNull()
    stub({ REMINDER_KEY: Buffer.alloc(31, 1).toString('base64') }); expect(reminderConfig()).toBeNull()
  })

  test('is null when NTFY_URL or NTFY_TOKEN is missing', () => {
    stub({ NTFY_TOKEN: '' }); expect(reminderConfig()).toBeNull()
    stub({ NTFY_URL: undefined }); expect(reminderConfig()).toBeNull()
  })
})

test('publish throws NtfyError when the answer stalls after the headers', async () => {
  vi.useFakeTimers()
  try {
    const fake = (async () => new Response(new ReadableStream({ start() {} }), { status: 200 })) as unknown as typeof fetch
    const p = publish(cfg, msg, fake)
    const check = expect(p).rejects.toThrow(new NtfyError("ntfy didn't answer in 10 s"))
    await vi.advanceTimersByTimeAsync(10_000)
    await check
  } finally {
    vi.useRealTimers()
  }
})
