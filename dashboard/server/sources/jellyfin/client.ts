import { jsonFetch } from '../../lib/http'

export type JellyfinConfig = { baseUrl: string; apiKey: string; userId: string }

export type JellyfinItem = {
  Id: string
  Name: string
  Type: string
  SeriesName?: string
  ParentIndexNumber?: number
  IndexNumber?: number
  Genres?: string[]
  ProductionYear?: number
  RunTimeTicks?: number
  Artists?: string[]
  Album?: string
  SeriesId?: string
  SeriesPrimaryImageTag?: string
  UserData?: { Played?: boolean; PlayCount?: number; LastPlayedDate?: string; PlaybackPositionTicks?: number }
}

/** One entry of `GET /Sessions`; only the fields "now watching" reads. */
export type JellyfinSession = {
  Id: string
  UserId?: string
  UserName?: string
  Client?: string
  DeviceName?: string
  NowPlayingItem?: {
    Id: string
    Name: string
    Type: string
    SeriesName?: string
    SeriesId?: string
    ParentIndexNumber?: number
    IndexNumber?: number
    RunTimeTicks?: number
    Artists?: string[]
    AlbumId?: string
    ChannelName?: string
    CurrentProgram?: { Name?: string }
  }
  PlayState?: { PositionTicks?: number; IsPaused?: boolean }
}

const ITEM_FIELDS = 'Genres,Studios,ProductionYear,RunTimeTicks,SeriesName,ParentIndexNumber,IndexNumber'

export function jellyfinClient(cfg: Pick<JellyfinConfig, 'baseUrl' | 'apiKey'> & { userId?: string }, fetchFn: typeof fetch) {
  const base = cfg.baseUrl.replace(/\/$/, '')
  const headers = { 'Authorization': `MediaBrowser Token="${cfg.apiKey}"`, 'Content-Type': 'application/json' }
  const get = <T>(path: string) => jsonFetch<T>(`${base}${path}`, { headers }, fetchFn)
  const post = <T>(path: string, body?: unknown) =>
    jsonFetch<T>(`${base}${path}`, { method: 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body) }, fetchFn)

  return {
    info: () => get<{ ServerName: string; Version: string }>('/System/Info'),
    users: async () => (await get<{ Id: string; Name: string }[]>('/Users')).map(u => ({ id: u.Id, name: u.Name })),
    plugins: () => get<{ Name: string; Version: string }[]>('/Plugins'),
    /** Playback Reporting plugin's SQL endpoint. Its response really spells the key `colums`. */
    reportingQuery: (sql: string) =>
      post<{ colums: string[]; results: string[][] }>('/user_usage_stats/submit_custom_query', { CustomQueryString: sql, ReplaceUserId: false }),
    async items(ids: string[]): Promise<JellyfinItem[]> {
      const out: JellyfinItem[] = []
      for (let i = 0; i < ids.length; i += 100) {
        const q = new URLSearchParams({ ids: ids.slice(i, i + 100).join(','), Fields: ITEM_FIELDS, Recursive: 'true' })
        if (cfg.userId) q.set('userId', cfg.userId)
        out.push(...(await get<{ Items: JellyfinItem[] }>(`/Items?${q}`)).Items)
      }
      return out
    },
    /** These items as one user sees them: whether played, and the saved position. */
    async userItems(userId: string, ids: string[]): Promise<JellyfinItem[]> {
      const out: JellyfinItem[] = []
      for (let i = 0; i < ids.length; i += 100) {
        const q = new URLSearchParams({ Ids: ids.slice(i, i + 100).join(','), Fields: 'UserData', Recursive: 'true' })
        out.push(...((await get<{ Items?: JellyfinItem[] }>(`/Users/${encodeURIComponent(userId)}/Items?${q}`)).Items ?? []))
      }
      return out
    },
    async playedItems(userId: string): Promise<JellyfinItem[]> {
      const out: JellyfinItem[] = []
      for (let start = 0; ; start += 500) {
        const q = new URLSearchParams({
          Filters: 'IsPlayed', Recursive: 'true', IncludeItemTypes: 'Movie,Episode,Audio,AudioBook',
          Fields: `${ITEM_FIELDS},UserData`, StartIndex: String(start), Limit: '500',
        })
        const page = await get<{ Items: JellyfinItem[]; TotalRecordCount: number }>(`/Users/${userId}/Items?${q}`)
        out.push(...page.Items)
        if (page.Items.length < 500 || out.length >= page.TotalRecordCount) return out
      }
    },
    /** The next unwatched episode of a series for `userId`, or null. */
    /** Jellyfin's own "Continue watching" for a user: items with a saved position. */
    async resumeItems(userId: string): Promise<JellyfinItem[]> {
      const q = new URLSearchParams({ Limit: '20', Fields: 'RunTimeTicks,SeriesName,ParentIndexNumber,IndexNumber,UserData', MediaTypes: 'Video' })
      return (await get<{ Items?: JellyfinItem[] }>(`/Users/${encodeURIComponent(userId)}/Items/Resume?${q}`)).Items ?? []
    },
    async nextUp(userId: string, seriesId: string): Promise<JellyfinItem | null> {
      const q = new URLSearchParams({ UserId: userId, SeriesId: seriesId, Limit: '1', Fields: ITEM_FIELDS })
      return (await get<{ Items?: JellyfinItem[] }>(`/Shows/NextUp?${q}`)).Items?.[0] ?? null
    },
    /** Sessions active in the last 2 minutes (every user's: callers filter to the user's). */
    sessions: () => get<JellyfinSession[]>('/Sessions?activeWithinSeconds=120'),
    /** The libraries (Shows, Movies, Trailers…), each with its top folder's id. */
    libraries: () => get<{ Name: string; ItemId: string; CollectionType?: string }[]>('/Library/VirtualFolders'),
    /** Every item id under a library, 500 a page. */
    async libraryItemIds(parentId: string): Promise<string[]> {
      const out: string[] = []
      for (let start = 0; ; start += 500) {
        const q = new URLSearchParams({ ParentId: parentId, Recursive: 'true', Fields: '', StartIndex: String(start), Limit: '500' })
        const page = await get<{ Items?: { Id: string }[]; TotalRecordCount?: number }>(`/Items?${q}`)
        const items = page.Items ?? []
        out.push(...items.map(i => i.Id))
        if (items.length < 500 || out.length >= (page.TotalRecordCount ?? 0)) return out
      }
    },
    installPlugin: (name: string) => post<unknown>(`/Packages/Installed/${encodeURIComponent(name)}`),
    restart: () => post<unknown>('/System/Restart'),
  }
}

export type JellyfinClient = ReturnType<typeof jellyfinClient>
