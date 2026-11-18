import { jsonFetch } from '../../lib/http'

export type ImmichConfig = { baseUrl: string; apiKey: string }

export type ImmichAsset = {
  id: string
  type: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'OTHER'
  /** The real moment the photo was taken (UTC). */
  fileCreatedAt: string
  /** The camera's wall-clock time, written as if it were UTC. */
  localDateTime: string
  updatedAt: string
  duration: string | null
  isFavorite: boolean
  width?: number | null
  height?: number | null
  exifInfo?: { latitude?: number | null; longitude?: number | null; city?: string | null; state?: string | null; country?: string | null } | null
  people?: { id: string; name: string }[]
}

export type ImmichPerson = { id: string; name: string; birthDate: string | null; isHidden: boolean }

export function immichClient(cfg: ImmichConfig, fetchFn: typeof fetch) {
  const base = cfg.baseUrl.replace(/\/$/, '')
  const headers = { 'x-api-key': cfg.apiKey, 'Content-Type': 'application/json', 'Accept': 'application/json' }
  return {
    me: () => jsonFetch<{ id: string; name: string }>(`${base}/api/users/me`, { headers }, fetchFn),
    async search(body: { updatedAfter?: string; page: number; size: number }) {
      const res = await jsonFetch<{ assets: { items: ImmichAsset[]; nextPage: string | null } }>(`${base}/api/search/metadata`, {
        method: 'POST', headers, body: JSON.stringify({ ...body, withExif: true, withPeople: true, order: 'asc' }), timeoutMs: 60_000,
      }, fetchFn)
      return res.assets
    },
    async people(): Promise<ImmichPerson[]> {
      const out: ImmichPerson[] = []
      for (let page = 1; ; page++) {
        const res = await jsonFetch<{ people: ImmichPerson[]; hasNextPage?: boolean }>(
          `${base}/api/people?withHidden=true&page=${page}&size=500`, { headers }, fetchFn)
        out.push(...res.people)
        if (!res.hasNextPage || !res.people.length) return out
      }
    },
    thumbnail: (id: string, size: 'thumbnail' | 'preview') =>
      fetchFn(`${base}/api/assets/${encodeURIComponent(id)}/thumbnail?size=${size}`, { headers: { 'x-api-key': cfg.apiKey } }),
  }
}
