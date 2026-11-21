import { type SQL, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '../db/client'
import { addDays, localDate, tzOffsetMinutes } from '../lib/dates'
import { queryRows } from '../lib/sql'
import { RangeQuery, previousRange, rangeWindow } from '../places/range'
import { getSetting } from '../settings/store'
import { latestSnapshot } from '../snapshots/store'
import { datesBetween } from './coding/range'
import { artistGenres } from '../sources/musicbrainz/genres'
import type {
  Play as MusicPlay, MusicSource, MusicSummary, PlaylistCard, SpotifyTerm, SpotifyTopRow, TopKind, TopRow,
} from '../../shared/types/music'
import type { TodayView } from '../../shared/types/insights'
import type { Item } from './day'

type ArtistSnapshot = { name?: string; genres?: string[]; image?: string | null }
type Music = Pick<TodayView['music'], 'genres' | 'artists'>

const TOP_ARTISTS = 5
const TOP_GENRES = 8
const round1 = (n: number) => Math.round(n * 10) / 10

/** The Spotify artist id of a play's first artist (from `spotify:artist:<id>`), or null for local files. */
function firstArtist(it: Item): { id: string; name: string } | null {
  const a = (it.e.data as { artists?: { id?: unknown; uri?: unknown; name?: unknown }[] }).artists?.[0]
  if (!a) return null
  const id = typeof a.id === 'string' ? a.id : typeof a.uri === 'string' && a.uri.startsWith('spotify:artist:') ? a.uri.split(':')[2] : null
  return id ? { id, name: typeof a.name === 'string' ? a.name : id } : null
}

/**
 * Genres and top artists for a day's Spotify plays. Each play's minutes are split evenly across the
 * genres of its first artist (latest `artist:<id>` snapshot, else MusicBrainz); artists with neither add no genres.
 */
export async function musicDetails(db: Db, plays: Item[]): Promise<Music> {
  const minutes = new Map<string, { name: string; min: number }>()
  const byPlay: { id: string; min: number }[] = []
  for (const it of plays) {
    const a = firstArtist(it)
    if (!a) continue
    byPlay.push({ id: a.id, min: it.min })
    const cur = minutes.get(a.id)
    minutes.set(a.id, { name: cur?.name ?? a.name, min: (cur?.min ?? 0) + it.min })
  }

  const snapshots = new Map<string, ArtistSnapshot | null>(await Promise.all(
    [...minutes.keys()].map(async id => [id, (await latestSnapshot<ArtistSnapshot>(db, 'spotify', `artist:${id}`))?.data ?? null] as const),
  ))

  // Spotify no longer fills artist genres; MusicBrainz's (by artist name) stand in.
  const mb = await artistGenres(db, [...minutes.values()].map(m => m.name.trim().toLowerCase()))
  const genreMinutes = new Map<string, number>()
  for (const { id, min } of byPlay) {
    const own = snapshots.get(id)?.genres ?? []
    const genres = own.length ? own : mb.get((minutes.get(id)?.name ?? '').trim().toLowerCase()) ?? []
    for (const g of genres) genreMinutes.set(g, (genreMinutes.get(g) ?? 0) + min / genres.length)
  }

  return {
    genres: [...genreMinutes.entries()].sort((a, b) => b[1] - a[1]).slice(0, TOP_GENRES).map(([name, m]) => ({ name, minutes: round1(m) })),
    artists: [...minutes.entries()].sort((a, b) => b[1].min - a[1].min).slice(0, TOP_ARTISTS).map(([id, { name }]) => ({
      id,
      name: snapshots.get(id)?.name ?? name,
      image: snapshots.get(id)?.image ? `/api/images/spotify-artist/${id}` : null,
    })),
  }
}

/* ---------- The Music page (stage 1d-3) ---------- */

type Row = { source: string; start_at: Date | string; end_at: Date | string | null; data: Record<string, unknown> }
/** One play from any source, normalised. `artistIds[0]` (Spotify only) finds the genres; keys merge songs across sources. */
type P = MusicPlay & { start: Date; artistIds: string[]; genres: string[] | null; albumKey: string | null; trackKey: string; contextUri: string | null }

const SKIP_MS = 30_000
const TOP_N = 8
const PIE_GENRES = 7
const lower = (s: string) => s.trim().toLowerCase()
const asDate = (v: Date | string) => (v instanceof Date ? v : new Date(v))
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)

function sourceFilter(sources: MusicSource[]): SQL {
  const parts: SQL[] = []
  if (sources.includes('spotify')) parts.push(sql`(source = 'spotify' and kind = 'play')`)
  if (sources.includes('jellyfin')) parts.push(sql`(source = 'jellyfin' and kind = 'watch' and data->>'itemType' = 'Audio')`)
  // YouTube: Takeout's music entries (plays) and music videos watched live (the Mac, the TV).
  if (sources.includes('youtube')) parts.push(sql`(source = 'youtube' and (kind = 'play' or (kind = 'watch' and data->>'music' = 'true')))`)
  return parts.length ? sql`(${sql.join(parts, sql` or `)})` : sql`false`
}

function toPlay(r: Row): P {
  const d = r.data
  const start = asDate(r.start_at)
  const end = r.end_at ? asDate(r.end_at) : null
  if (r.source === 'spotify') {
    const ms = Number(d.msPlayed ?? 0)
    const artists = ((d.artists as { name?: string; uri?: string }[] | undefined) ?? []).map(a => a.name ?? '').filter(Boolean)
    const fromUri = ((d.artists as { uri?: string }[] | undefined) ?? [])
      .map(a => (a.uri?.startsWith('spotify:artist:') ? a.uri.split(':')[2] : null)).filter((x): x is string => Boolean(x))
    const artistIds = Array.isArray(d.artistIds) && d.artistIds.length ? (d.artistIds as string[]) : fromUri
    const albumId = str(d.albumId)
    const title = str(d.name) ?? ''
    const album = str(d.album)
    return {
      at: start.toISOString(), start, minutes: ms / 60_000, title, artists, album, source: 'spotify', skipped: ms < SKIP_MS,
      image: albumId && str(d.albumImage) ? `/api/images/spotify-album/${albumId}` : null,
      artistIds, genres: null,
      albumKey: album ? `${lower(album)}|${lower(artists[0] ?? '')}` : null,
      trackKey: `${lower(title)}|${lower(artists[0] ?? '')}`,
      contextUri: str((d.context as { uri?: unknown } | null)?.uri),
    }
  }
  if (r.source === 'jellyfin') {
    const title = str(d.name) ?? ''
    const artists = Array.isArray(d.artists) ? (d.artists as string[]).filter(Boolean) : []
    const album = str(d.album)
    const itemId = str(d.itemId)
    return {
      at: start.toISOString(), start, minutes: end ? Math.max(0, end.getTime() - start.getTime()) / 60_000 : 0,
      title, artists, album, source: 'jellyfin', skipped: false,
      image: itemId ? `/api/images/jellyfin/${itemId}` : null,
      artistIds: [], genres: Array.isArray(d.genres) ? (d.genres as string[]) : [],
      albumKey: album ? `${lower(album)}|${lower(artists[0] ?? '')}` : null,
      trackKey: `${lower(title)}|${lower(artists[0] ?? '')}`,
      contextUri: null,
    }
  }
  const title = str(d.title) ?? ''
  const channel = str(d.channel)
  return {
    at: start.toISOString(), start, minutes: end ? Math.max(0, end.getTime() - start.getTime()) / 60_000 : 0,
    title, artists: channel ? [channel] : [], album: null, source: 'youtube', skipped: false, image: null,
    artistIds: [], genres: [], albumKey: null, trackKey: `${lower(title)}|${lower(channel ?? '')}`, contextUri: null,
  }
}

async function loadPlays(db: Db, from: string, to: string, sources: MusicSource[]): Promise<P[]> {
  const w = rangeWindow({ from, to })
  const rows = await queryRows<Row>(db, sql`
    select source, start_at, end_at, data from event
    where ${sourceFilter(sources)} and start_at >= ${w.from.toISOString()} and start_at < ${w.to.toISOString()}
    order by start_at`)
  return rows.map(toPlay)
}

/** Latest snapshot of each `artist:<id>` asked for: name, genres and whether it has an image. */
async function artistSnapshots(db: Db, ids: string[]): Promise<Map<string, ArtistSnapshot>> {
  if (!ids.length) return new Map()
  const kinds = [...new Set(ids)].map(id => `artist:${id}`)
  const rows = await queryRows<{ kind: string; data: ArtistSnapshot }>(db, sql`
    select distinct on (kind) kind, data from snapshot
    where source = 'spotify' and kind in (${sql.join(kinds.map(k => sql`${k}`), sql`, `)})
    order by kind, taken_on desc`)
  return new Map(rows.map(r => [r.kind.slice('artist:'.length), r.data]))
}

/**
 * A play's genres: the Jellyfin item's own, else the Spotify artist snapshot's (Spotify stopped filling these),
 * else MusicBrainz's for its first artist.
 */
function genresOf(p: P, artists: Map<string, ArtistSnapshot>, mb: Map<string, string[]>): string[] {
  if (p.genres?.length) return p.genres
  const spotify = p.artistIds[0] ? artists.get(p.artistIds[0])?.genres ?? [] : []
  if (spotify.length) return spotify
  return p.artists[0] ? mb.get(lower(p.artists[0])) ?? [] : []
}

/** Genre minutes: each play's minutes split evenly across its genres. */
function genreMinutes(plays: P[], artists: Map<string, ArtistSnapshot>, mb: Map<string, string[]>): Map<string, number> {
  const out = new Map<string, number>()
  for (const p of plays) {
    const genres = genresOf(p, artists, mb)
    for (const g of genres) out.set(lower(g), (out.get(lower(g)) ?? 0) + p.minutes / genres.length)
  }
  return out
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const round1x = (n: number) => Math.round(n * 10) / 10
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0)
const topKey = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null

function localHour(d: Date): number {
  return new Date(d.getTime() + tzOffsetMinutes(d) * 60_000).getUTCHours()
}

async function firstPlays(db: Db, sources: MusicSource[]): Promise<Map<string, Date>> {
  const rows = await queryRows<{ name: string; first: Date | string }>(db, sql`
    select lower(name) as name, min(start_at) as first from (
      select start_at, a->>'name' as name from event, jsonb_array_elements(case when jsonb_typeof(data->'artists') = 'array' then data->'artists' else '[]'::jsonb end) a
        where source = 'spotify' and kind = 'play' and ${sources.includes('spotify')}
      union all
      select start_at, a #>> '{}' from event, jsonb_array_elements(case when jsonb_typeof(data->'artists') = 'array' then data->'artists' else '[]'::jsonb end) a
        where source = 'jellyfin' and kind = 'watch' and data->>'itemType' = 'Audio' and ${sources.includes('jellyfin')}
      union all
      select start_at, data->>'channel' from event where source = 'youtube' and (kind = 'play' or (kind = 'watch' and data->>'music' = 'true')) and ${sources.includes('youtube')}
    ) t where name is not null and name <> '' group by 1`)
  return new Map(rows.map(r => [r.name, asDate(r.first)]))
}

async function savedTracksOn(db: Db, date: string): Promise<number | null> {
  const [row] = await queryRows<{ n: number }>(db, sql`
    select jsonb_array_length(data) as n from snapshot
    where source = 'spotify' and kind = 'saved-tracks' and taken_on <= ${date} and jsonb_typeof(data) = 'array'
    order by taken_on desc limit 1`)
  return row ? Number(row.n) : null
}

function periodFigures(plays: P[], first: Map<string, Date>, w: { from: Date; to: Date }) {
  const artists = new Set(plays.flatMap(p => p.artists.map(lower)))
  return {
    minutes: round1x(sum(plays.map(p => p.minutes))),
    plays: plays.length,
    distinctTracks: new Set(plays.map(p => p.trackKey)).size,
    artists: artists.size,
    newArtists: [...artists].filter((a) => { const f = first.get(a); return f && f >= w.from && f < w.to }).length,
    skippedPct: pct(plays.filter(p => p.skipped).length, plays.length),
  }
}

export async function buildMusicSummary(db: Db, from: string, to: string, sources: MusicSource[]): Promise<MusicSummary> {
  const prev = previousRange({ from, to })
  const [cur, before, first] = await Promise.all([
    loadPlays(db, from, to, sources), loadPlays(db, prev.from, prev.to, sources), firstPlays(db, sources),
  ])
  const [artists, mb] = await Promise.all([
    artistSnapshots(db, [...cur, ...before].map(p => p.artistIds[0]).filter((x): x is string => Boolean(x))),
    artistGenres(db, [...cur, ...before].map(p => lower(p.artists[0] ?? ''))),
  ])
  const a = periodFigures(cur, first, rangeWindow({ from, to }))
  const b = periodFigures(before, first, rangeWindow(prev))
  const gCur = genreMinutes(cur, artists, mb)
  const gPrev = genreMinutes(before, artists, mb)

  const zero = (): Record<MusicSource, number> => ({ spotify: 0, jellyfin: 0, youtube: 0 })
  const days = new Map<string, Record<MusicSource, number>>()
  const prevDays = new Map<string, number>()
  const bySource = zero()
  const perHour = Array<number>(24).fill(0)
  for (const p of cur) {
    const date = localDate(p.start)
    const row = days.get(date) ?? zero()
    row[p.source] += p.minutes
    days.set(date, row)
    bySource[p.source] += p.minutes
    perHour[localHour(p.start)] += p.minutes
  }
  for (const p of before) {
    const date = localDate(p.start)
    prevDays.set(date, (prevDays.get(date) ?? 0) + p.minutes)
  }
  const dates = datesBetween(from, to)
  const perDay = dates.map((date, i) => {
    const row = days.get(date) ?? zero()
    return {
      date,
      bySource: { spotify: round1x(row.spotify), jellyfin: round1x(row.jellyfin), youtube: round1x(row.youtube) },
      previous: round1x(prevDays.get(addDays(prev.from, i)) ?? 0),
    }
  })

  const genreTotal = sum([...gCur.values()])
  const prevTotal = sum([...gPrev.values()])
  const sorted = [...gCur.entries()].sort((x, y) => y[1] - x[1])
  const genres = sorted.slice(0, PIE_GENRES).map(([name, min]) => ({
    name, minutes: round1x(min), share: pct(min, genreTotal), previousShare: pct(gPrev.get(name) ?? 0, prevTotal),
  }))
  const rest = sorted.slice(PIE_GENRES)
  if (rest.length) {
    const restMin = sum(rest.map(r => r[1]))
    const restPrev = prevTotal - sum(genres.map(g => gPrev.get(g.name) ?? 0))
    genres.push({ name: 'Other', minutes: round1x(restMin), share: pct(restMin, genreTotal), previousShare: pct(Math.max(0, restPrev), prevTotal) })
  }

  const [liked, likedBefore, apiKey, imports, firstSpotify] = await Promise.all([
    savedTracksOn(db, to), savedTracksOn(db, prev.to), getSetting<string>(db, 'youtube.apiKey'),
    queryRows<{ source: string }>(db, sql`select distinct source from import_file where source in ('spotify', 'youtube')`),
    queryRows<{ first: Date | string | null }>(db, sql`select min(start_at) as first from event where source = 'spotify' and kind = 'play'`),
  ])
  const imported = new Set(imports.map(i => i.source))
  const firstPlay = firstSpotify[0]?.first

  const c = <T>(value: T, previous: T) => ({ value, previous })
  return {
    tiles: {
      minutes: c(a.minutes, b.minutes),
      plays: c(a.plays, b.plays),
      distinctTracks: c(a.distinctTracks, b.distinctTracks),
      artists: c(a.artists, b.artists),
      newArtists: c(a.newArtists, b.newArtists),
      skippedPct: c(a.skippedPct, b.skippedPct),
      topGenre: c(topKey(gCur), topKey(gPrev)),
      likedSongs: c(liked, likedBefore),
    },
    perDay,
    bySource: { spotify: round1x(bySource.spotify), jellyfin: round1x(bySource.jellyfin), youtube: round1x(bySource.youtube) },
    perHour: perHour.map(round1x),
    genres,
    youtubeMissingKey: !apiKey,
    imports: { spotifyExport: imported.has('spotify'), youtube: imported.has('youtube'), spotifyFirstPlay: firstPlay ? localDate(asDate(firstPlay)) : null },
  }
}

/** The newest plays first, at most `limit`. */
export async function buildPlays(db: Db, from: string, to: string, sources: MusicSource[], limit = 50): Promise<MusicPlay[]> {
  const plays = await loadPlays(db, from, to, sources)
  return plays.reverse().slice(0, limit).map(({ at, minutes, title, artists, album, source, skipped, image }) =>
    ({ at, minutes: round1x(minutes * 10) / 10, title, artists, album, source, skipped, image }))
}

const SOURCE_LABEL: Record<MusicSource, string> = { spotify: 'Spotify', jellyfin: 'Jellyfin', youtube: 'YouTube' }

type Agg = { name: string; artist: string; value: number; sources: Set<MusicSource>; image: string | null; artistId: string | null }

function aggregate(kind: TopKind, plays: P[]): Agg[] {
  const m = new Map<string, Agg>()
  for (const p of plays) {
    const artist = p.artists[0] ?? ''
    const key = kind === 'artists' ? lower(artist) : kind === 'tracks' ? p.trackKey : p.albumKey
    if (!key || (kind === 'artists' && !artist)) continue
    const name = kind === 'artists' ? artist : kind === 'tracks' ? p.title : p.album!
    const a = m.get(key) ?? { name, artist, value: 0, sources: new Set<MusicSource>(), image: null, artistId: null }
    a.value += kind === 'tracks' ? 1 : p.minutes
    a.sources.add(p.source)
    if (kind !== 'artists') a.image ??= p.image
    if (kind === 'artists') a.artistId ??= p.artistIds[0] ?? null
    m.set(key, a)
  }
  return [...m.values()].sort((x, y) => y.value - x.value || x.name.localeCompare(y.name))
}

const keyOf = (kind: TopKind, a: Agg) => (kind === 'artists' ? lower(a.name) : `${lower(a.name)}|${lower(a.artist)}`)

/** The top 8: artists and albums by minutes, songs by plays, each with its rank in the period before. */
export async function buildTop(db: Db, kind: TopKind, from: string, to: string, sources: MusicSource[]): Promise<TopRow[]> {
  const prev = previousRange({ from, to })
  const [cur, before] = await Promise.all([loadPlays(db, from, to, sources), loadPlays(db, prev.from, prev.to, sources)])
  const top = aggregate(kind, cur).slice(0, TOP_N)
  const prevRank = new Map(aggregate(kind, before).map((a, i) => [keyOf(kind, a), i + 1]))
  const snaps = kind === 'artists' ? await artistSnapshots(db, top.map(t => t.artistId).filter((x): x is string => Boolean(x))) : new Map()
  const mb = kind === 'artists' ? await artistGenres(db, top.map(t => lower(t.name))) : new Map<string, string[]>()
  // Artists in Spotify's own top lists have an image there even before their own snapshot exists.
  const listed = kind === 'artists' ? new Set((await queryRows<{ id: string }>(db, sql`
    select distinct a->>'id' as id from snapshot s, jsonb_array_elements(case when jsonb_typeof(s.data) = 'array' then s.data else '[]'::jsonb end) a
    where s.source = 'spotify' and s.kind like 'top-artists:%' and a->>'image' is not null`)).map(r => r.id)) : new Set<string>()
  return top.map((a, i) => {
    const src = [...a.sources].map(s => SOURCE_LABEL[s]).join(', ')
    const snap = a.artistId ? snaps.get(a.artistId) : undefined
    return {
      rank: i + 1,
      name: a.name,
      sub: kind === 'artists' ? [snap?.genres?.[0] ?? mb.get(lower(a.name))?.[0], src].filter(Boolean).join(' · ') : `${a.artist || 'Unknown artist'} · ${src}`,
      value: kind === 'tracks' ? a.value : round1x(a.value),
      previousRank: prevRank.get(keyOf(kind, a)) ?? null,
      image: kind === 'artists' ? (snap?.image || (a.artistId && listed.has(a.artistId)) ? `/api/images/spotify-artist/${a.artistId}` : null) : a.image,
    }
  })
}

type PlaylistSnapshot = { id?: string; name?: string; tracks?: number | null; image?: string | null }

/** Spotify playlists (latest snapshot), ordered by plays from each in the range. */
export async function buildPlaylists(db: Db, from: string, to: string): Promise<PlaylistCard[]> {
  const snap = await latestSnapshot<PlaylistSnapshot[]>(db, 'spotify', 'playlists')
  const list = (Array.isArray(snap?.data) ? snap.data : []).filter(p => typeof p?.id === 'string')
  const plays = await loadPlays(db, from, to, ['spotify'])
  const counts = new Map<string, number>()
  for (const p of plays) if (p.contextUri?.startsWith('spotify:playlist:')) counts.set(p.contextUri.split(':')[2], (counts.get(p.contextUri.split(':')[2]) ?? 0) + 1)
  return list.map(p => ({
    id: p.id!,
    name: p.name ?? 'Untitled playlist',
    tracks: typeof p.tracks === 'number' ? p.tracks : null,
    image: p.image ? `/api/images/spotify-playlist/${p.id}` : null,
    playsInRange: counts.get(p.id!) ?? 0,
    url: `https://open.spotify.com/playlist/${p.id}`,
  })).sort((a, b) => b.playsInRange - a.playsInRange || a.name.localeCompare(b.name))
}

type TopArtistSnap = { id?: string; name?: string; image?: string | null }

/** Spotify's own top artists for a term, with movement against the previous saved day. */
export async function buildSpotifyTop(db: Db, term: SpotifyTerm): Promise<SpotifyTopRow[]> {
  const rows = await queryRows<{ data: TopArtistSnap[] }>(db, sql`
    select data from snapshot where source = 'spotify' and kind = ${`top-artists:${term}`}
    order by taken_on desc limit 2`)
  const [latest, before] = rows.map(r => (Array.isArray(r.data) ? r.data : []))
  if (!latest) return []
  const prevRank = before ? new Map(before.map((a, i) => [a.id, i + 1])) : null
  return latest.slice(0, 10).map((a, i) => {
    const was = prevRank?.get(a.id)
    return {
      rank: i + 1,
      name: a.name ?? '',
      image: a.image && a.id ? `/api/images/spotify-artist/${a.id}` : null,
      movement: !prevRank ? null : was === undefined ? 'new' : was - (i + 1),
    }
  })
}

const SourceParam = z.enum(['all', 'spotify', 'jellyfin', 'youtube']).default('all')
const sourcesOf = (s: z.infer<typeof SourceParam>): MusicSource[] => (s === 'all' ? ['spotify', 'jellyfin', 'youtube'] : [s])

/** `?from&to` (at most 400 days) and `source=all|spotify|jellyfin|youtube`. */
export function parseMusicQuery(raw: unknown): { from: string; to: string; sources: MusicSource[] } {
  const { from, to } = RangeQuery.parse(raw)
  const { source } = z.object({ source: SourceParam }).parse(raw)
  return { from, to, sources: sourcesOf(source) }
}
