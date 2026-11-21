import { sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { listEvents } from '../events/store'
import { addDays, localDate, startOfLocalDay, tzOffsetMinutes } from '../lib/dates'
import { getSourceConfig } from '../lib/sourceConfig'
import { queryRows } from '../lib/sql'
import { previousRange, rangeWindow } from '../places/range'
import { type JellyfinConfig, jellyfinClient } from '../sources/jellyfin/client'
import type { TodayView } from '../../shared/types/insights'
import type { ContinueItem, FilmMonth, HistoryRow, WatchingSummary } from '../../shared/types/watching'
import { WATCH_KINDS, type WatchKind, watchKindSql } from './watchKind'
import { excludedItemIds, isExcluded, notExcludedSql } from '../sources/jellyfin/excluded'

const DAY_MS = 86_400_000
const WINDOW_DAYS = 7
const FINISHED = 0.9
const MAX_ITEMS = 3

type Continue = TodayView['watching'][number]

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/**
 * Unfinished things to pick up again: the latest watch per series (episodes) or per item (films)
 * in the 7 days up to `until`, kept when less than 90% of the runtime was watched. Newest first.
 */
export async function continueWatching(db: Db, until: Date): Promise<Continue[]> {
  const [events, excluded] = await Promise.all([listEvents(db, { from: new Date(until.getTime() - WINDOW_DAYS * DAY_MS), to: until, sources: ['jellyfin'] }), excludedItemIds(db)])
  // Oldest first, so the last write per key is the latest watch.
  const latest = new Map<string, (typeof events)[number]>()
  for (const e of events) {
    const d = e.data as Record<string, unknown>
    if (e.kind !== 'watch' || d.itemType === 'Audio' || isExcluded(excluded, d.itemId)) continue
    latest.set(str(d.series) ? `series:${d.series}` : `item:${str(d.itemId) ?? e.externalId}`, e)
  }

  const items: (Continue & { at: number })[] = []
  for (const e of latest.values()) {
    const d = e.data as Record<string, unknown>
    const runtimeSec = num(d.runtimeSec)
    const watchedSec = num(d.durationSec)
    if (!runtimeSec || watchedSec === null) continue
    const progress = watchedSec / runtimeSec
    if (progress >= FINISHED) continue
    const series = str(d.series)
    const itemId = str(d.itemId) ?? e.externalId
    const base = { itemId, progress: Math.round(progress * 100) / 100, at: e.startAt.getTime() }
    if (series) {
      const parts = [num(d.season) !== null ? `S${d.season}` : null, num(d.episode) !== null ? `E${d.episode}` : null, str(d.name)]
      items.push({ ...base, title: series, sub: parts.filter(Boolean).join(' · '), kind: 'episode' })
    } else {
      items.push({ ...base, title: str(d.name) ?? 'Unknown', sub: `${Math.max(0, Math.round((runtimeSec - watchedSec) / 60))} m left`, kind: 'film' })
    }
  }
  return items.sort((a, b) => b.at - a.at).slice(0, MAX_ITEMS).map(({ at, ...rest }) => rest)
}

/* ---------- The Watching page (stage 1d-3) ---------- */

type Row = { id: number; start_at: Date | string; end_at: Date | string | null; data: Record<string, unknown>; k: WatchKind }
type W = { start: Date; min: number; d: Record<string, unknown>; kind: WatchKind; film: boolean; played: boolean }

const asDate = (v: Date | string) => (v instanceof Date ? v : new Date(v))
const PAGE = 25
const CONTINUE_DAYS = 30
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
  }
}

const episodeLabel = (season: unknown, episode: unknown) =>
  [num(season) !== null ? `S${season}` : null, num(episode) !== null ? `E${episode}` : null].filter(Boolean).join(' · ')
const seriesImage = (d: Record<string, unknown>, itemId: string) =>
  (str(d.seriesId) ? `/api/images/jellyfin-series/${str(d.seriesId)}` : `/api/images/jellyfin/${itemId}`)

/**
 * Continue watching for the page: the unfinished series and films of the last 30 days (newest first), and for a
 * series whose latest episode was finished, the next episode Jellyfin offers ("next up"). At most six.
 */
export async function buildContinue(db: Db, now: Date, fetchFn: typeof fetch = fetch): Promise<ContinueItem[]> {
  const ws = filmOrSeries(await loadWatches(db, new Date(now.getTime() - CONTINUE_DAYS * DAY_MS), now))
  const latest = new Map<string, W>()
  for (const w of ws) if (!w.played) latest.set(keyOf(w), w)
  const ordered = [...latest.values()].sort((x, y) => y.start.getTime() - x.start.getTime())

  const cfg = await getSourceConfig<JellyfinConfig>(db, 'jellyfin')
  const client = cfg?.userId ? jellyfinClient(cfg, fetchFn) : null
  const out: ContinueItem[] = []
  for (const w of ordered) {
    if (out.length >= CONTINUE_MAX) break
    const itemId = str(w.d.itemId) ?? ''
    const rt = num(w.d.runtimeSec)
    const watched = num(w.d.durationSec)
    if (!rt || watched === null) continue
    const progress = watched / rt
    const series = str(w.d.series)
    if (progress < FINISHED) {
      if (series) {
        out.push({ itemId, title: series, sub: [episodeLabel(w.d.season, w.d.episode), `${Math.round((rt - watched) / 60)} of ${Math.round(rt / 60)} m left`].filter(Boolean).join(' · '),
          progress: round1(progress * 100) / 100, kind: 'episode', nextUp: false, image: seriesImage(w.d, itemId) })
      } else {
        out.push({ itemId, title: str(w.d.name) ?? 'Unknown', sub: `Film · stopped at ${minutesText(watched / 60)}`, progress: round1(progress * 100) / 100, kind: 'film', nextUp: false, image: `/api/images/jellyfin/${itemId}` })
      }
      continue
    }
    const seriesId = str(w.d.seriesId)
    if (!series || !seriesId || !client) continue
    const next = await client.nextUp(cfg!.userId!, seriesId).catch(() => null)
    if (!next) continue
    out.push({ itemId: next.Id, title: series, sub: `${episodeLabel(next.ParentIndexNumber, next.IndexNumber)} · next up`.replace(/^ · /, ''), progress: 0, kind: 'episode', nextUp: true, image: `/api/images/jellyfin-series/${seriesId}` })
  }
  return out
}

/** Every watch in the range, newest first, 25 a page (`page` from 1). */
export async function buildHistory(db: Db, from: string, to: string, page: number): Promise<{ rows: HistoryRow[]; total: number }> {
  const w = rangeWindow({ from, to })
  const ws = (await loadWatches(db, w.from, w.to)).reverse()
  const rows = ws.slice((page - 1) * PAGE, page * PAGE).map((x): HistoryRow => {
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

/** Films watched from `from` to `to`, by the local month watched (newest month first); a film stopped before 90% shows where. */
export async function buildFilms(db: Db, from: string, to: string): Promise<FilmMonth[]> {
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
  for (const f of byFilm.values()) {
    const stopped = !f.played && f.rt && f.min * 60 < f.rt * FINISHED
    row.get(f.month)!.films.push({ itemId: f.itemId, title: f.title, date: f.date, runtimeMin: f.rt === null ? null : Math.round(f.rt / 60), stoppedAtMin: stopped ? Math.round(f.min) : null })
  }
  for (const m of months) m.films.sort((a, b) => a.date.localeCompare(b.date))
  return months.map(m => ({ ...m, minutes: Math.round(m.minutes) }))
}

/** 'YYYY-MM' moved by n months. */
function addMonths(ym: string, n: number): string {
  const i = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + n
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`
}
