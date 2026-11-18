import type { Db } from '../db/client'
import { latestSnapshot } from '../snapshots/store'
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
 * genres of its first artist (latest `artist:<id>` snapshot); artists without a snapshot add no genres.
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

  const genreMinutes = new Map<string, number>()
  for (const { id, min } of byPlay) {
    const genres = snapshots.get(id)?.genres ?? []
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
