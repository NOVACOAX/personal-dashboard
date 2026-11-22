import { sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { addDays, localDate, startOfLocalDay, tzOffsetMinutes } from '../lib/dates'
import { getSourceConfig } from '../lib/sourceConfig'
import { queryRows } from '../lib/sql'
import { previousRange, rangeWindow } from '../places/range'
import { type JellyfinConfig, jellyfinClient } from '../sources/jellyfin/client'
import { normId } from '../sources/jellyfin/map'
import type { TodayView } from '../../shared/types/insights'
import type { ContinueItem, FilmMonth, HistoryRow, WatchingSummary } from '../../shared/types/watching'
import { WATCH_KINDS, type WatchKind, watchKindSql } from './watchKind'
import { excludedItemIds, isExcluded, notExcludedSql } from '../sources/jellyfin/excluded'

const DAY_MS = 86_400_000
const FINISHED = 0.9
const MAX_ITEMS = 3

type Continue = TodayView['watching'][number]

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Today's card: Continue watching by the same rules as the Watching page, at most three. */
export async function continueWatching(db: Db, until: Date, fetchFn: typeof fetch = fetch): Promise<Continue[]> {
  return (await buildContinue(db, until, fetchFn, MAX_ITEMS)).map(({ itemId, title, sub, progress, kind }) => ({ itemId, title, sub, progress, kind: kind === 'film' ? 'film' : 'episode' }))
}

/* ---------- The Watching page (stage 1d-3) ---------- */

type Row = { id: number; start_at: Date | string; end_at: Date | string | null; data: Record<string, unknown>; k: WatchKind }
type W = { start: Date; min: number; d: Record<string, unknown>; kind: WatchKind; film: boolean; played: boolean }

const asDate = (v: Date | string) => (v instanceof Date ? v : new Date(v))
const PAGE = 25
const CONTINUE_MAX = 6
const LATE_NIGHT_MIN = 5 * 60
const round1 = (n: number) => Math.round(n * 10) / 10
const sumOf = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const minutesText = (min: number) => {
  const m = Math.max(0, Math.round(min))
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} m` : `${m} m`
}

/** Every watch (film, series, TV, YouTube; see `watchKind`) starting in [from, to). */
async function loadWatches(db: Db, from: Date, to: Date): Promise<W[]> {
  const excluded = await excludedItemIds(db)
  const rows = await queryRows<Row>(db, sql`
    select * from (
      select e.id, e.start_at, e.end_at, e.data, ${watchKindSql} as k from event e
      where e.kind = 'watch' and e.source in ('jellyfin', 'youtube')
        and e.start_at >= ${from.toISOString()} and e.start_at < ${to.toISOString()}
        and (e.source <> 'jellyfin' or ${notExcludedSql(excluded)})
        -- YouTube counts once it's the user's (the Mac, Takeout, or a TV span matched to his Takeout).
        and (e.source <> 'youtube' or e.data->>'owner' = 'mine')
    ) w where k is not null
    order by start_at`)
  return rows.map((r) => {
    const start = asDate(r.start_at)
    const end = r.end_at ? asDate(r.end_at) : start
    return { start, min: Math.max(0, end.getTime() - start.getTime()) / 60_000, d: r.data, kind: r.k, film: r.k === 'film', played: r.data.origin === 'played-flag' }
  })
}
/** Film and series watches only: Continue watching, Films and "in progress" are about those. */
const filmOrSeries = (ws: W[]) => ws.filter(w => w.kind === 'film' || w.kind === 'series')

/** Minutes after local midnight, with starts before 05:00 counted as the evening before (24:xx). */
function startMinute(d: Date): number {
  const local = new Date(d.getTime() + tzOffsetMinutes(d) * 60_000)
  const m = local.getUTCHours() * 60 + local.getUTCMinutes()
  return m < LATE_NIGHT_MIN ? m + 24 * 60 : m
}
function median(xs: number[]): number | null {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor((s.length - 1) / 2)]!
}
const hhmm = (m: number | null) => (m === null ? null : `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`)

function keyOf(w: W): string {
  return str(w.d.series) ? `series:${w.d.series}` : `item:${str(w.d.itemId) ?? ''}`
}
/** Latest watch per series or film whose last session stopped before 90% of the runtime. */
function unfinished(ws: W[]): W[] {
  const latest = new Map<string, W>()
  for (const w of filmOrSeries(ws)) latest.set(keyOf(w), w)
  return [...latest.values()].filter((w) => {
    const rt = num(w.d.runtimeSec)
    const watched = num(w.d.durationSec)
    return !w.played && rt && watched !== null && watched / rt < FINISHED
  })
}

function figures(ws: W[]) {
  const genres = new Map<string, number>()
  for (const w of ws) {
    const gs = Array.isArray(w.d.genres) ? (w.d.genres as string[]) : []
    for (const g of gs) genres.set(g, (genres.get(g) ?? 0) + w.min / gs.length)
  }
  const timed = ws.filter(w => !w.played)
  const of = (k: WatchKind) => round1(sumOf(ws.filter(w => w.kind === k).map(w => w.min)))
  return {
    minutes: round1(sumOf(ws.map(w => w.min))),
    byKind: WATCH_KINDS.map(kind => ({ kind, minutes: of(kind) })),
    tvMinutes: of('tv'),
    youtubeMinutes: of('youtube'),
    episodes: new Set(ws.filter(w => w.kind === 'series').map(w => str(w.d.itemId))).size,
    films: new Set(ws.filter(w => w.film).map(w => str(w.d.itemId))).size,
    inProgress: unfinished(ws).length,
    genres,
    topGenre: [...genres.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
    usualStart: hhmm(median(timed.map(w => startMinute(w.start)))),
  }
}

/** Monday of the local week a date falls in. */
function mondayOf(date: string): string {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay()
  return addDays(date, -((day + 6) % 7))
}

export async function buildWatchingSummary(db: Db, from: string, to: string): Promise<WatchingSummary> {
  const prev = previousRange({ from, to })
  const w = rangeWindow({ from, to })
  const pw = rangeWindow(prev)
  const [cur, before] = await Promise.all([loadWatches(db, w.from, w.to), loadWatches(db, pw.from, pw.to)])
  const a = figures(cur)
  const b = figures(before)

  const weeks = new Map<string, { seriesMin: number; filmMin: number; tvMin: number; youtubeMin: number }>()
  for (let d = mondayOf(from); d <= to; d = addDays(d, 7)) weeks.set(d, { seriesMin: 0, filmMin: 0, tvMin: 0, youtubeMin: 0 })
  const WEEK_KEY = { film: 'filmMin', series: 'seriesMin', tv: 'tvMin', youtube: 'youtubeMin' } as const
  const series = new Map<string, Set<string>>()
  const perHour = Array<number>(24).fill(0)
  for (const x of cur) {
    const date = localDate(x.start)
    const wk = weeks.get(mondayOf(date))
    if (wk) wk[WEEK_KEY[x.kind]] += x.min
    const name = str(x.d.series)
    if (name) series.set(name, (series.get(name) ?? new Set()).add(str(x.d.itemId) ?? String(x.start)))
    if (!x.played) perHour[startMinute(x.start) % (24 * 60) / 60 | 0] += x.min
  }
  const latestFilm = [...cur].reverse().find(x => x.film)
  const [unmatched] = await queryRows<{ min: number }>(db, sql`
    select coalesce(sum(extract(epoch from (coalesce(end_at, start_at) - start_at))), 0)::float8 / 60 as min from event
    where source = 'youtube' and kind = 'watch' and data->>'origin' = 'tv' and data->>'owner' is null
      and coalesce(data->>'music', '') <> 'true'
      and start_at >= ${w.from.toISOString()} and start_at < ${w.to.toISOString()}`)
  const c = <T>(value: T, previous: T) => ({ value, previous })
  return {
    tiles: {
      minutes: c(a.minutes, b.minutes),
      tvMinutes: c(a.tvMinutes, b.tvMinutes),
      youtubeMinutes: c(a.youtubeMinutes, b.youtubeMinutes),
      episodes: c(a.episodes, b.episodes),
      films: c(a.films, b.films),
      inProgress: c(a.inProgress, b.inProgress),
      topGenre: c(a.topGenre, b.topGenre),
      usualStart: c(a.usualStart, b.usualStart),
    },
    perWeek: [...weeks.entries()].map(([weekStart, v]) => ({ weekStart, seriesMin: round1(v.seriesMin), filmMin: round1(v.filmMin), tvMin: round1(v.tvMin), youtubeMin: round1(v.youtubeMin) })),
    byKind: a.byKind,
    genres: [...a.genres.entries()].sort((x, y) => y[1] - x[1]).map(([name, m]) => ({ name, minutes: round1(m) })),
    series: [...series.entries()].map(([name, eps]) => ({ name, episodes: eps.size })).sort((x, y) => y.episodes - x.episodes || x.name.localeCompare(y.name)).slice(0, 8),
    perHour: perHour.map(round1),
    latestFilm: latestFilm ? str(latestFilm.d.name) : null,
    youtubeUnmatchedMinutes: round1(Number(unmatched?.min ?? 0)),
  }
}

const TICKS_PER_SEC = 10_000_000
/** Films barely started (a trailer-length peek, a wrong click) aren't worth picking up. */
export const MIN_FILM_POSITION_SEC = 600
export const NEXT_UP_DAYS = 7

/**
 * Continue watching (the user, 2026-11-21), from Jellyfin's own per-user state, not Playback Reporting's rows:
 * those keep only short pieces of each sitting, so a finished film read as "a few minutes in".
 * - In progress: Jellyfin's resume list, without trailers, played items, films under 10 minutes in, or anything at
 *   90% or more of its runtime.
 * - Next up: for each series watched in the 7 days up to `now` without an episode in progress, Jellyfin's next episode.
 * Newest activity first, at most `max`. Jellyfin not connected or not answering: nothing (never a guess).
 */
export async function buildContinue(db: Db, now: Date, fetchFn: typeof fetch = fetch, max = CONTINUE_MAX): Promise<ContinueItem[]> {
  const cfg = await getSourceConfig<JellyfinConfig>(db, 'jellyfin')
  if (!cfg?.userId || !cfg.apiKey) return []
  const client = jellyfinClient(cfg, fetchFn)
  const resume = await client.resumeItems(cfg.userId).catch(() => null)
  if (!resume) return []
  const excluded = await excludedItemIds(db)

  const out: (ContinueItem & { at: number })[] = []
  const inProgressSeries = new Set<string>()
  for (const i of resume) {
    if (isExcluded(excluded, i.Id) || i.UserData?.Played) continue
    const rt = (i.RunTimeTicks ?? 0) / TICKS_PER_SEC
    const pos = (i.UserData?.PlaybackPositionTicks ?? 0) / TICKS_PER_SEC
    if (!rt || pos <= 0 || pos / rt >= FINISHED) continue
    const episode = i.Type === 'Episode'
    if (!episode && pos < MIN_FILM_POSITION_SEC) continue
    const at = Date.parse(i.UserData?.LastPlayedDate ?? '') || 0
    const progress = Math.round((pos / rt) * 100) / 100
    if (episode) {
      if (i.SeriesId) inProgressSeries.add(normId(i.SeriesId))
      const label = [i.ParentIndexNumber != null ? `S${i.ParentIndexNumber}` : null, i.IndexNumber != null ? `E${i.IndexNumber}` : null].filter(Boolean).join(' ')
      out.push({ at, itemId: i.Id, title: i.SeriesName ?? i.Name, sub: [label, `${Math.round((rt - pos) / 60)} of ${Math.round(rt / 60)} m left`].filter(Boolean).join(' · '),
        progress, kind: 'episode', nextUp: false, image: i.SeriesId ? `/api/images/jellyfin-series/${i.SeriesId}` : `/api/images/jellyfin/${i.Id}` })
    } else {
      out.push({ at, itemId: i.Id, title: i.Name, sub: `stopped at ${minutesText(pos / 60)}`, progress, kind: 'film', nextUp: false, image: `/api/images/jellyfin/${i.Id}` })
    }
  }

  // Series watched this week (any origin), newest first, each once.
  const recent = (await loadWatches(db, new Date(now.getTime() - NEXT_UP_DAYS * DAY_MS), now)).filter(w => w.kind === 'series' && str(w.d.seriesId))
  const lastBySeries = new Map<string, { id: string; name: string; at: number }>()
  for (const w of recent) lastBySeries.set(normId(str(w.d.seriesId)!), { id: str(w.d.seriesId)!, name: str(w.d.series) ?? 'Unknown', at: w.start.getTime() })
  for (const [key, x] of [...lastBySeries.entries()].sort((a, b) => b[1].at - a[1].at)) {
    if (inProgressSeries.has(key)) continue
    const next = await client.nextUp(cfg.userId, x.id).catch(() => null)
    if (!next || isExcluded(excluded, next.Id)) continue
    const label = [next.ParentIndexNumber != null ? `S${next.ParentIndexNumber}` : null, next.IndexNumber != null ? `E${next.IndexNumber}` : null].filter(Boolean).join(' ')
    out.push({ at: x.at, itemId: next.Id, title: next.SeriesName ?? x.name, sub: [label, 'next up'].filter(Boolean).join(' · '), progress: 0, kind: 'episode', nextUp: true, image: `/api/images/jellyfin-series/${x.id}` })
  }
  return out.sort((a, b) => b.at - a.at).slice(0, max).map(({ at, ...rest }) => rest)
}

/** Every watch in the range, newest first, 25 a page (`page` from 1). */
export async function buildHistory(db: Db, from: string, to: string, page: number): Promise<{ rows: HistoryRow[]; total: number }> {
  const w = rangeWindow({ from, to })
  const ws = (await loadWatches(db, w.from, w.to)).reverse()
  const rows = ws.slice((page - 1) * PAGE, page * PAGE).map((x): HistoryRow => {
    if (x.kind === 'youtube') return youtubeRow(x)
    const itemId = str(x.d.itemId) ?? ''
    const series = str(x.d.series)
    const rt = num(x.d.runtimeSec)
    return {
      at: x.played ? null : x.start.toISOString(),
      date: localDate(x.start),
      itemId,
      title: series ?? str(x.d.name) ?? 'Unknown',
      episodeTitle: series ? str(x.d.name) : null,
      season: num(x.d.season),
      episode: num(x.d.episode),
      genres: Array.isArray(x.d.genres) ? (x.d.genres as string[]) : [],
      watchedMin: x.played ? null : round1(x.min),
      runtimeMin: rt === null ? null : Math.round(rt / 60),
      recordedBy: x.played ? 'Marked as watched' : 'Playback Reporting',
      image: `/api/images/jellyfin/${itemId}`,
      kind: x.kind === 'series' ? 'episode' : x.kind,
    }
  })
  return { rows, total: ws.length }
}

const YT_DEVICE = { tv: 'TV', mac: 'Mac', other: 'Phone or other' } as Record<string, string>
const YT_RECORDED = { tv: 'TV over ADB', extension: 'Browser extension', takeout: 'Google Takeout' } as Record<string, HistoryRow['recordedBy']>

/** A YouTube watch in History: title, channel and device, the thumbnail through the image proxy. */
function youtubeRow(x: W): HistoryRow {
  const videoId = str(x.d.videoId)
  return {
    at: x.start.toISOString(), date: localDate(x.start), itemId: videoId ?? '',
    title: str(x.d.title) ?? 'YouTube video',
    episodeTitle: [str(x.d.channel), YT_DEVICE[str(x.d.device) ?? 'other'] ?? 'Phone or other'].filter(Boolean).join(' · '),
    season: null, episode: null, genres: [], watchedMin: round1(x.min), runtimeMin: null,
    recordedBy: YT_RECORDED[str(x.d.origin) ?? 'takeout'] ?? 'Google Takeout',
    image: videoId ? `/api/images/youtube-thumb/${videoId}` : null,
    kind: 'youtube',
    link: videoId ? `https://www.youtube.com/watch?v=${videoId}` : null,
  }
}

/**
 * Whether each film is finished, from Jellyfin's own state for the user (Playback Reporting keeps only short pieces of a
 * sitting, so its minutes said "stopped at 6 m" for a film he finished). Null when Jellyfin isn't connected or answering.
 */
async function filmStates(db: Db, ids: string[], fetchFn: typeof fetch): Promise<Map<string, { played: boolean; positionMin: number | null }> | null> {
  const cfg = await getSourceConfig<JellyfinConfig>(db, 'jellyfin')
  if (!cfg?.userId || !cfg.apiKey || !ids.length) return null
  const items = await jellyfinClient(cfg, fetchFn).userItems(cfg.userId, ids).catch(() => null)
  if (!items) return null
  return new Map(items.map(i => [normId(i.Id), {
    played: i.UserData?.Played === true,
    positionMin: i.UserData?.PlaybackPositionTicks ? Math.round(i.UserData.PlaybackPositionTicks / TICKS_PER_SEC / 60) : null,
  }]))
}

/**
 * Films watched from `from` to `to`, by the local month watched (newest month first). A film shows where it stopped only
 * when Jellyfin says it isn't played: at Jellyfin's saved position, else at the minutes Playback Reporting saw.
 */
export async function buildFilms(db: Db, from: string, to: string, fetchFn: typeof fetch = fetch): Promise<FilmMonth[]> {
  const w = rangeWindow({ from, to })
  const ws = await loadWatches(db, w.from, w.to)
  // One row per calendar month the range touches, newest first; months without films included.
  const months: FilmMonth[] = []
  for (let m = to.slice(0, 7); m >= from.slice(0, 7); m = addMonths(m, -1)) months.push({ month: m, films: [], minutes: 0 })
  const row = new Map(months.map(m => [m.month, m]))
  // One entry per film per month: sittings add up, and the film counts as stopped only if they come to less than 90%.
  const byFilm = new Map<string, { month: string; itemId: string; title: string; date: string; rt: number | null; min: number; played: boolean }>()
  for (const x of ws) {
    if (!x.film) continue
    const date = localDate(x.start)
    if (date < from || date > to) continue
    const month = date.slice(0, 7)
    const itemId = str(x.d.itemId) ?? ''
    const key = `${month}:${itemId || str(x.d.name)}`
    const f = byFilm.get(key) ?? { month, itemId, title: str(x.d.name) ?? 'Unknown', date, rt: num(x.d.runtimeSec), min: 0, played: false }
    f.min += x.min
    f.date = date
    f.played ||= x.played
    byFilm.set(key, f)
    row.get(month)!.minutes += x.min
  }
  const states = await filmStates(db, [...new Set([...byFilm.values()].filter(f => !f.played && f.itemId).map(f => f.itemId))], fetchFn)
  for (const f of byFilm.values()) {
    const state = states?.get(normId(f.itemId))
    // Without Jellyfin's word there is no claim either way: the short pieces would say "stopped" for a finished film.
    const stoppedAt = f.played || !states || !state || state.played ? null
      : state.positionMin ?? (f.rt && f.min * 60 < f.rt * FINISHED ? Math.round(f.min) : null)
    row.get(f.month)!.films.push({ itemId: f.itemId, title: f.title, date: f.date, runtimeMin: f.rt === null ? null : Math.round(f.rt / 60), stoppedAtMin: stoppedAt })
  }
  for (const m of months) m.films.sort((a, b) => a.date.localeCompare(b.date))
  return months.map(m => ({ ...m, minutes: Math.round(m.minutes) }))
}

/** 'YYYY-MM' moved by n months. */
function addMonths(ym: string, n: number): string {
  const i = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + n
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`
}
