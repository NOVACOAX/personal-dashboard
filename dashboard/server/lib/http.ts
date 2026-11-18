export class HttpError extends Error {
  constructor(public status: number, public reason: string) {
    super(`HTTP ${status}${reason ? `: ${reason}` : ''}`)
  }
}

/** The most useful line from an error body: JSON `error`/`message`/`errors`, else the start of the text. */
export async function errorReason(res: Response): Promise<string> {
  const text = await res.text().catch(() => '')
  try {
    const body = JSON.parse(text) as Record<string, unknown>
    for (const key of ['error_description', 'message', 'error', 'title']) {
      const v = body[key]
      if (typeof v === 'string' && v) return v
      if (v && typeof v === 'object' && typeof (v as { message?: unknown }).message === 'string') return (v as { message: string }).message
    }
    if (Array.isArray(body.errors)) return body.errors.map(e => typeof e === 'string' ? e : JSON.stringify(e)).join('; ')
  } catch { /* not JSON */ }
  return text.trim().slice(0, 200)
}

/** JSON request with a timeout and readable errors. 204 → null. */
export async function jsonFetch<T>(
  url: string,
  init: RequestInit & { timeoutMs?: number },
  fetchFn: typeof fetch,
): Promise<T> {
  const { timeoutMs = 30_000, ...rest } = init
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error(`timed out after ${timeoutMs} ms: ${url.split('?')[0]}`)), timeoutMs)
  try {
    const res = await fetchFn(url, { ...rest, signal: controller.signal })
    if (!res.ok) throw new HttpError(res.status, await errorReason(res))
    if (res.status === 204) return null as T
    return await res.json() as T
  } catch (err) {
    if (controller.signal.aborted) throw controller.signal.reason
    throw err
  } finally {
    clearTimeout(timer)
  }
}
