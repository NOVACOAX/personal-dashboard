// Open Library is called only by the server, with a plain user agent and nothing about the user.
const HEADERS = { 'User-Agent': 'PersonalDashboard/1.0', 'Accept': 'application/json' }
const TIMEOUT_MS = 15_000
const FIELDS = 'key,title,author_name,first_publish_year,number_of_pages_median,cover_i,subject'

export type OpenLibraryHit = { key: string; title: string; authors: string[]; year: number | null; pages: number | null; coverId: number | null; subjects: string[] }

export class OpenLibraryError extends Error {
  constructor(public status: number) {
    super(`Open Library: HTTP ${status}`)
  }
}

const TRIES = 3

/** The connection from the server to Open Library sometimes drops mid-handshake (seen 2026-11-19), so a dropped
 * connection is tried again, up to three times. An HTTP error answer is final. */
async function getJson<T>(url: string, fetchFn: typeof fetch): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    let res: Response
    try {
      res = await fetchFn(url, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) })
    } catch (err) {
      if (attempt >= TRIES) throw err
      continue
    }
    if (!res.ok) throw new OpenLibraryError(res.status)
    return res.json() as Promise<T>
  }
}

type Doc = { key?: string; title?: string; author_name?: string[]; first_publish_year?: number; number_of_pages_median?: number; cover_i?: number; subject?: string[] }

async function searchWith(params: Record<string, string>, fetchFn: typeof fetch): Promise<OpenLibraryHit[]> {
  const q = new URLSearchParams({ ...params, limit: '10', fields: FIELDS })
  const body = await getJson<{ docs?: Doc[] }>(`https://openlibrary.org/search.json?${q}`, fetchFn)
  return (body.docs ?? []).filter(d => typeof d.key === 'string' && typeof d.title === 'string').map(d => ({
    key: d.key!, title: d.title!, authors: d.author_name ?? [], year: d.first_publish_year ?? null,
    pages: d.number_of_pages_median ?? null, coverId: d.cover_i ?? null, subjects: d.subject ?? [],
  }))
}

/** A free search (the add-a-book box). */
export async function search(q: string, fetchFn: typeof fetch = fetch): Promise<OpenLibraryHit[]> {
  return searchWith({ q }, fetchFn)
}

/** A search by title and author; with no docs, once more by title alone. The caller still checks the hits (`bestMatch`). */
export async function searchBook(b: { title: string; author?: string | null }, fetchFn: typeof fetch = fetch): Promise<OpenLibraryHit[]> {
  const author = b.author?.trim()
  const hits = await searchWith(author ? { title: b.title, author } : { title: b.title }, fetchFn)
  if (hits.length || !author) return hits
  return searchWith({ title: b.title }, fetchFn)
}

/** A work (`/works/OL…W`): its description (a string or `{ value }`) and subjects. */
export async function work(key: string, fetchFn: typeof fetch = fetch): Promise<{ description: string | null; subjects: string[] }> {
  if (!/^\/works\/OL\d+W$/.test(key)) return { description: null, subjects: [] }
  const body = await getJson<{ description?: string | { value?: string }; subjects?: unknown[] }>(`https://openlibrary.org${key}.json`, fetchFn)
  const d = typeof body.description === 'string' ? body.description : body.description?.value
  return { description: d?.trim() || null, subjects: (body.subjects ?? []).filter((x): x is string => typeof x === 'string') }
}

export async function workDescription(key: string, fetchFn: typeof fetch = fetch): Promise<string | null> {
  return (await work(key, fetchFn)).description
}

export const coverUrl = (coverId: string) => `https://covers.openlibrary.org/b/id/${coverId}-L.jpg`
export const COVER_HEADERS = { 'User-Agent': HEADERS['User-Agent'] }
