const BASE = 'https://wakatime.com/api/v1'

export type Duration = { project: string; time: number; duration: number; [k: string]: unknown }
export type DaySummary = { range: { date: string; [k: string]: unknown }; [k: string]: unknown }

export class WakaTimeError extends Error {
  constructor(public status: number) {
    super(`wakatime: HTTP ${status}`)
  }
}

export function wakatimeClient(apiKey: string, fetchFn: typeof fetch) {
  const headers = { Authorization: `Basic ${Buffer.from(apiKey).toString('base64')}` }
  async function get<T>(path: string): Promise<T> {
    const res = await fetchFn(`${BASE}${path}`, { headers })
    if (!res.ok) throw new WakaTimeError(res.status)
    return res.json() as Promise<T>
  }
  return {
    me: () => get<unknown>('/users/current'),
    summaries: (start: string, end: string) =>
      get<{ data: DaySummary[] }>(`/users/current/summaries?start=${start}&end=${end}`),
    durations: (date: string) =>
      get<{ data: Duration[]; timezone?: string }>(`/users/current/durations?date=${date}`),
  }
}
