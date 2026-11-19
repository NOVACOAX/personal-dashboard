const MAX_REDIRECTS = 3
const SECOND_LEVEL = new Set(['co', 'com', 'ac', 'or', 'go', 'ne', 'gov', 'org', 'net', 'edu', 'sc', 'me'])

/** The registrable part of a host, roughly: `docs.google.com` → `google.com`, `www.bbc.co.uk` → `bbc.co.uk`. */
export function siteOf(host: string): string {
  const parts = host.toLowerCase().replace(/\.$/, '').split('.')
  const n = parts.length >= 3 && parts[parts.length - 1]!.length === 2 && SECOND_LEVEL.has(parts[parts.length - 2]!) ? 3 : 2
  return parts.slice(-n).join('.')
}

/** Hosts on the same site as `host`: itself, its subdomains, its parent site and that site's other subdomains. */
export function sameSite(host: string): (h: string) => boolean {
  const site = siteOf(host)
  return h => h.toLowerCase() === site || h.toLowerCase().endsWith(`.${site}`)
}

/** Hosts that are, or end in, one of `domains`. */
export const hostIn = (domains: string[]) => (h: string) => domains.some(d => h.toLowerCase() === d || h.toLowerCase().endsWith(`.${d}`))

/**
 * fetch that follows at most 3 redirects itself, each to an https URL whose host `allow` accepts, so an
 * allowed address can't bounce the server to somewhere else (an internal address, another site).
 */
export async function safeFetch(url: string, allow: (host: string) => boolean, fetchFn: typeof fetch = fetch, init: RequestInit = {}): Promise<Response> {
  let current = url
  for (let hop = 0; ; hop++) {
    const res = await fetchFn(current, { ...init, redirect: 'manual' })
    if (res.status < 300 || res.status >= 400 || !res.headers.get('location')) return res
    if (hop >= MAX_REDIRECTS) throw new Error('too many redirects')
    const next = new URL(res.headers.get('location')!, current)
    if (next.protocol !== 'https:') throw new Error(`redirect to ${next.protocol} refused (https only)`)
    if (!allow(next.hostname)) throw new Error(`redirect to ${next.hostname} refused`)
    current = next.href
  }
}
