import { safeFetch, sameSite } from '../../server/lib/safeFetch'

function redirects(map: Record<string, string>) {
  const seen: string[] = []
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    seen.push(url)
    expect(init?.redirect).toBe('manual')
    if (map[url]) return new Response(null, { status: 302, headers: { location: map[url]! } })
    return new Response('img', { status: 200 })
  }) as typeof fetch & { seen: string[] }
  fn.seen = seen
  return fn
}

test('follows redirects only to allowed hosts, over https, at most 3 times', async () => {
  const ok = redirects({ 'https://github.com/favicon.ico': 'https://www.github.com/favicon.ico' })
  expect((await safeFetch('https://github.com/favicon.ico', sameSite('github.com'), ok)).status).toBe(200)
  expect(ok.seen).toEqual(['https://github.com/favicon.ico', 'https://www.github.com/favicon.ico'])

  const evil = redirects({ 'https://site.com/favicon.ico': 'https://evil.example/x' })
  await expect(safeFetch('https://site.com/favicon.ico', sameSite('site.com'), evil)).rejects.toThrow('redirect to evil.example')
  expect(evil.seen).toEqual(['https://site.com/favicon.ico'])

  const plain = redirects({ 'https://site.com/a': 'http://site.com/b' })
  await expect(safeFetch('https://site.com/a', sameSite('site.com'), plain)).rejects.toThrow('https')

  const loop = redirects({ 'https://a.com/1': 'https://a.com/2', 'https://a.com/2': 'https://a.com/3', 'https://a.com/3': 'https://a.com/4', 'https://a.com/4': 'https://a.com/5' })
  await expect(safeFetch('https://a.com/1', sameSite('a.com'), loop)).rejects.toThrow('too many redirects')
})

test('sameSite allows the domain, its subdomains and its parent site, nothing else', () => {
  const allow = sameSite('docs.google.com')
  expect(allow('docs.google.com')).toBe(true)
  expect(allow('www.google.com')).toBe(true)
  expect(allow('google.com')).toBe(true)
  expect(allow('evilgoogle.com')).toBe(false)
  expect(allow('google.com.evil.example')).toBe(false)
  expect(sameSite('bbc.co.uk')('www.bbc.co.uk')).toBe(true)
  expect(sameSite('bbc.co.uk')('other.co.uk')).toBe(false)
})
