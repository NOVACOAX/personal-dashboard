const BASE = 'https://wakatime.com/api/v1'

export type Duration = { project: string; time: number; duration: number; [k: string]: unknown }
export type DaySummary = { range: { date: string; [k: string]: unknown }; [k: string]: unknown }

export class WakaTimeError extends Error {
  constructor(public status: number, public reason = '') {
    super(`wakatime: HTTP ${status}${reason ? `: ${reason}` : ''}`)
  }
}

async function reasonOf(res: Response): Promise<string> {
  const text = await res.text().catch(() => '')
  try {
    const body = JSON.parse(text) as { error?: unknown; errors?: unknown }
    if (typeof body.error === 'string') return body.error
    if (Array.isArray(body.errors)) return body.errors.map(String).join('; ')
  } catch { /* not JSON */ }
  return text.slice(0, 200)
}

/**
 * `token` is a WakaTime personal OAuth token (wakatime.com/oauth). Plugin API keys are write-only
 * and get "403 API Keys are only for plugins".
 */
export function wakatimeClient(token: string, fetchFn: typeof fetch) {
  const headers = { Authorization: `Bearer ${token}` }
  async function get<T>(path: string): Promise<T> {
    const res = await fetchFn(`${BASE}${path}`, { headers })
    if (!res.ok) throw new WakaTimeError(res.status, await reasonOf(res))
    return res.json() as Promise<T>
  }
  return {
    me: () => get<unknown>('/users/current'),
    summaries: (start: string, end: string) =>
      get<{ data: DaySummary[] }>(`/users/current/summaries?start=${start}&end=${end}`),
    durations: (date: string) =>
      get<{ data: Duration[]; timezone?: string }>(`/users/current/durations?date=${date}`),
    /** The day's durations split by language as well as project. */
    durationsByLanguage: (date: string) =>
      get<{ data: (Duration & { language: string })[]; timezone?: string }>(`/users/current/durations?date=${date}&slice_by=language`),
    /** One project's daily summaries; each day holds `entities` (files) and `branches`. */
    projectSummaries: (project: string, start: string, end: string) =>
      get<{ data: DaySummary[] }>(`/users/current/summaries?project=${encodeURIComponent(project)}&start=${start}&end=${end}`),
  }
}
