import { HOME_TZ } from '../../lib/dates'
import { HttpError, jsonFetch } from '../../lib/http'
import type { AnnotationDto } from './annotations'

export type KavitaConfig = { baseUrl: string; apiKey: string }

/** Kavita 0.9 `ReadingHistoryItemDto`. */
export type ReadingHistoryItem = {
  sessionId: number
  isGeneratedSession: boolean
  startTimeUtc: string
  endTimeUtc: string
  seriesId: number
  seriesName: string
  seriesFormat: number
  chapters: unknown[]
  libraryName: string
  pagesRead: number
  wordsRead: number
  durationSeconds: number
  totalPages: number
}

const PAGE_SIZE = 100

/** Kavita 0.9.0.2 `ChapterDto` (inside a volume), the fields used here. */
export type KavitaChapterDto = { id: number; titleName?: string | null; title?: string | null; pages?: number; pagesRead?: number; volumeId?: number }
/** Kavita 0.9.0.2 `VolumeDto` (from `GET /api/Series/volumes?seriesId=`), captured 2026-11-21. `name` is often only the number. */
export type KavitaVolumeDto = { id: number; name: string; number: number; minNumber?: number; pages: number; pagesRead: number; seriesId: number; chapters: KavitaChapterDto[] }
/** Kavita 0.9.0.2 `LibraryDto`, the fields used here. `type` 2 is a Book library. */
export type KavitaLibraryDto = { id: number; name: string; type: number }

/** Kavita 0.9.0.2 `SeriesDto` (from `POST /api/Series/all-v2`), the fields used here. */
export type KavitaSeriesDto = { id: number; name: string; pages: number; pagesRead: number; libraryId: number; format: number; latestReadDate?: string }
/** Kavita 0.9.0.2 `SeriesMetadataDto`, the fields used here. */
export type KavitaSeriesMetadata = { summary?: string | null; genres?: { title?: string }[]; writers?: { name?: string }[]; releaseYear?: number }

/**
 * The JWT per Kavita and key, kept for the life of the process: the minute jobs build a client each run, and
 * logging in each time would mean a Kavita login every minute. A 401 logs in again.
 */
const tokens = new Map<string, string>()

/** Logs in with the user's API key (plugin auth) and re-logs in once when the JWT expires. */
export function kavitaClient(cfg: KavitaConfig, fetchFn: typeof fetch) {
  const base = cfg.baseUrl.replace(/\/$/, '')
  const cacheKey = `${base}\u0000${cfg.apiKey}`
  let token: string | null = tokens.get(cacheKey) ?? null

  async function login() {
    const q = new URLSearchParams({ apiKey: cfg.apiKey, pluginName: 'personal-dashboard' })
    const user = await jsonFetch<{ token: string; username?: string }>(`${base}/api/Plugin/authenticate?${q}`, { method: 'POST' }, fetchFn)
    token = user.token
    tokens.set(cacheKey, user.token)
    return user
  }

  async function get<T>(path: string): Promise<T> {
    if (!token) await login()
    try {
      return await jsonFetch<T>(`${base}${path}`, { headers: { Authorization: `Bearer ${token}` } }, fetchFn)
    } catch (err) {
      if (!(err instanceof HttpError && err.status === 401)) throw err
      await login()
      return jsonFetch<T>(`${base}${path}`, { headers: { Authorization: `Bearer ${token}` } }, fetchFn)
    }
  }

  async function post<T>(path: string, body: unknown): Promise<T> {
    if (!token) await login()
    const init = () => ({ method: 'POST', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    try {
      return await jsonFetch<T>(`${base}${path}`, init(), fetchFn)
    } catch (err) {
      if (!(err instanceof HttpError && err.status === 401)) throw err
      await login()
      return jsonFetch<T>(`${base}${path}`, init(), fetchFn)
    }
  }

  /**
   * Any call, answered as Kavita's own `Response` (not read): for the reader's pass-through, which streams bodies.
   * Same login and one re-login on 401. `signal` limits only the wait for the answer, never the body.
   */
  async function raw(method: string, pathAndQuery: string, init: { body?: string; headers?: Record<string, string>; signal?: AbortSignal } = {}): Promise<Response> {
    if (!token) await login()
    const send = () => fetchFn(`${base}${pathAndQuery}`, {
      method,
      headers: { ...init.headers, Authorization: `Bearer ${token}`, ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: init.body,
      signal: init.signal,
    })
    const res = await send()
    if (res.status !== 401) return res
    await res.body?.cancel()
    await login()
    return send()
  }

  // Paths checked against the running Kavita 0.9.0.2 on 2026-11-19 (its swagger page is off in production).
  return {
    login,
    raw,
    /** Every series in every library the key's user can see. */
    async allSeries(): Promise<KavitaSeriesDto[]> {
      const out: KavitaSeriesDto[] = []
      for (let page = 1; ; page++) {
        const items = await post<KavitaSeriesDto[]>(`/api/Series/all-v2?PageNumber=${page}&PageSize=${PAGE_SIZE}`, { statements: [], combination: 1, limitTo: 0 })
        out.push(...items)
        if (items.length < PAGE_SIZE) return out
      }
    },
    libraries: () => get<KavitaLibraryDto[]>('/api/Library/libraries'),
    volumes: (seriesId: number) => get<KavitaVolumeDto[]>(`/api/Series/volumes?seriesId=${seriesId}`),
    /** A volume's cover (no login needed; the API key goes in the query). */
    volumeCover: (volumeId: number) => fetchFn(`${base}/api/image/volume-cover?${new URLSearchParams({ volumeId: String(volumeId), apiKey: cfg.apiKey })}`, { signal: AbortSignal.timeout(15_000) }),
    seriesMetadata: (seriesId: number) => get<KavitaSeriesMetadata>(`/api/Series/metadata?seriesId=${seriesId}`),
    /** The cover image (no login needed; the API key goes in the query). */
    seriesCover: (seriesId: number) => fetchFn(`${base}/api/image/series-cover?${new URLSearchParams({ seriesId: String(seriesId), apiKey: cfg.apiKey })}`, { signal: AbortSignal.timeout(15_000) }),
    /** Every annotation (highlight) of the key's user, all pages (`POST /api/Annotation/all-filtered`, an empty filter). */
    async annotationsAll(): Promise<AnnotationDto[]> {
      const out: AnnotationDto[] = []
      for (let page = 1; ; page++) {
        const items = await post<AnnotationDto[]>(`/api/Annotation/all-filtered?PageNumber=${page}&PageSize=${PAGE_SIZE}`, { statements: [], combination: 1, limitTo: 0 })
        out.push(...items)
        if (items.length < PAGE_SIZE) return out
      }
    },
    /** Kavita only returns sessions in the libraries named here (none named: none returned). */
    readingHistory: ({ start, end, page, libraries = [] }: { start: string; end: string; page: number; libraries?: number[] }) => {
      const q = new URLSearchParams({ StartDate: start, EndDate: end, TimeZoneId: HOME_TZ, PageNumber: String(page), PageSize: String(PAGE_SIZE) })
      for (const id of libraries) q.append('Libraries', String(id))
      return get<ReadingHistoryItem[]>(`/api/Stats/reading-history?${q}`)
    },
    /** Every page of reading history between two dates (YYYY-MM-DD), in every library. */
    async readingHistoryAll(start: string, end: string): Promise<ReadingHistoryItem[]> {
      const libraries = (await get<KavitaLibraryDto[]>('/api/Library/libraries')).map(l => l.id)
      const out: ReadingHistoryItem[] = []
      for (let page = 1; ; page++) {
        const items = await this.readingHistory({ start, end, page, libraries })
        out.push(...items)
        if (items.length < PAGE_SIZE) return out
      }
    },
  }
}
