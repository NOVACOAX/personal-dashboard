type Route = unknown | { status: number; body?: unknown }

/**
 * Fake fetch: the first route whose key is contained in the request URL wins.
 * A value with a numeric `status` is returned with that status; anything else is a 200 JSON body.
 * Unmatched URLs return 404. Every requested URL is recorded in `calls`.
 */
export function fakeFetch(routes: Record<string, Route>) {
  const calls: { url: string; init?: RequestInit }[] = []
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    calls.push({ url, init })
    const key = Object.keys(routes).find(k => url.includes(k))
    if (!key) return new Response('not found', { status: 404 })
    const v = routes[key] as { status?: unknown; body?: unknown }
    if (v && typeof v === 'object' && typeof v.status === 'number') {
      return v.status === 204
        ? new Response(null, { status: 204 })
        : new Response(JSON.stringify(v.body ?? {}), { status: v.status, headers: { 'content-type': 'application/json' } })
    }
    return new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch & { calls: typeof calls }
  fn.calls = calls
  return fn
}
