import { HOME_TZ } from '../../lib/dates'
import { HttpError, jsonFetch } from '../../lib/http'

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

/** Logs in with the user's API key (plugin auth) and re-logs in once when the JWT expires. */
export function kavitaClient(cfg: KavitaConfig, fetchFn: typeof fetch) {
  const base = cfg.baseUrl.replace(/\/$/, '')
  let token: string | null = null

  async function login() {
    const q = new URLSearchParams({ apiKey: cfg.apiKey, pluginName: 'personal-dashboard' })
    const user = await jsonFetch<{ token: string; username?: string }>(`${base}/api/Plugin/authenticate?${q}`, { method: 'POST' }, fetchFn)
    token = user.token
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

  return {
    login,
    readingHistory: ({ start, end, page }: { start: string; end: string; page: number }) => {
      const q = new URLSearchParams({ StartDate: start, EndDate: end, TimeZoneId: HOME_TZ, PageNumber: String(page), PageSize: String(PAGE_SIZE) })
      return get<ReadingHistoryItem[]>(`/api/Stats/reading-history?${q}`)
    },
    /** Every page of reading history between two dates (YYYY-MM-DD). */
    async readingHistoryAll(start: string, end: string): Promise<ReadingHistoryItem[]> {
      const out: ReadingHistoryItem[] = []
      for (let page = 1; ; page++) {
        const items = await this.readingHistory({ start, end, page })
        out.push(...items)
        if (items.length < PAGE_SIZE) return out
      }
    },
  }
}
