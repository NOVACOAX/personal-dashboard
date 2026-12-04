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
  /** Milliseconds (Immich 3.1); older versions: "H:MM:SS.ffffff". */
  duration: number | string | null
  isFavorite: boolean
  width?: number | null
  height?: number | null
  exifInfo?: { latitude?: number | null; longitude?: number | null; city?: string | null; state?: string | null; country?: string | null } | null
  people?: { id: string; name: string }[]
}

/** GET /api/assets/:id: the asset with its full EXIF (the parts the viewer reads; Immich sends more). */
export type ImmichAssetDetail = Omit<ImmichAsset, 'exifInfo'> & {
  originalFileName?: string
  exifInfo?: (NonNullable<ImmichAsset['exifInfo']> & {
    make?: string | null
    model?: string | null
    lensModel?: string | null
    fNumber?: number | null
    /** "1/120" from Immich; seconds also accepted. */
    exposureTime?: string | number | null
    iso?: number | null
    focalLength?: number | null
    exifImageWidth?: number | null
    exifImageHeight?: number | null
    fileSizeInByte?: number | null
  }) | null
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
    asset: (id: string) => jsonFetch<ImmichAssetDetail>(`${base}/api/assets/${encodeURIComponent(id)}`, { headers }, fetchFn),
    /** Just the ids of every asset, a page at a time (for spotting deletions). */
    async idsPage(page: number): Promise<{ ids: string[]; nextPage: string | null }> {
      const res = await jsonFetch<{ assets: { items: { id: string }[]; nextPage: string | null } }>(`${base}/api/search/metadata`, {
        method: 'POST', headers, body: JSON.stringify({ page, size: 1000, withExif: false, withPeople: false }), timeoutMs: 120_000,
      }, fetchFn)
      return { ids: res.assets.items.map(a => a.id), nextPage: res.assets.nextPage }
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
      fetchFn(`${base}/api/assets/${encodeURIComponent(id)}/thumbnail?size=${size}`, { headers: { 'x-api-key': cfg.apiKey }, signal: AbortSignal.timeout(15_000) }),
    /**
     * The video, transcoded for playback; `range` is passed through so the browser can seek. No overall timeout:
     * the body streams for as long as the video plays (the caller limits only the wait for the answer).
     */
    video: (id: string, range?: string, signal?: AbortSignal) =>
      fetchFn(`${base}/api/assets/${encodeURIComponent(id)}/video/playback`, {
        headers: { 'x-api-key': cfg.apiKey, ...(range ? { Range: range } : {}) },
        signal,
      }),
    /** Names a person (stage 3 people). Needs a key with the person.update permission, else HTTP 403. */
    renamePerson: async (id: string, name: string): Promise<void> => {
      await jsonFetch(`${base}/api/people/${encodeURIComponent(id)}`, { method: 'PUT', headers, body: JSON.stringify({ name }) }, fetchFn)
    },
    personThumbnail: (id: string) =>
      fetchFn(`${base}/api/people/${encodeURIComponent(id)}/thumbnail`, { headers: { 'x-api-key': cfg.apiKey }, signal: AbortSignal.timeout(15_000) }),
  }
}
