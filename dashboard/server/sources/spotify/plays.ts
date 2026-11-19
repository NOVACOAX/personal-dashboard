import type { Db } from '../../db/client'
import { type NewEvent, deleteEvents, listEvents, upsertEvents } from '../../events/store'

export type Play = {
  origin: 'live' | 'recent' | 'history'
  uri: string
  type: 'track' | 'episode' | 'local'
  name: string
  artists: { uri?: string; name: string }[]
  album: string | null
  endAt: Date
  msPlayed: number
  msPlayedEstimated?: boolean
  extra?: Record<string, unknown>
  /** Album art and ids: set by live and recently-played; the export leaves them null for `spotify-artwork` to fill. */
  art?: PlayArt
}

export type PlayContext = { type: string; uri: string }
export type PlayArt = { albumId: string | null; albumImage: string | null; artistIds: string[]; context: PlayContext | null }

type SpotifyImage = { url: string; width?: number | null; height?: number | null }

/** The smallest image at least 64 px wide (Spotify lists them largest first); the last one when sizes are missing. */
export function pickAlbumImage(images: SpotifyImage[] | null | undefined): string | null {
  if (!images?.length) return null
  const sized = images.filter(i => typeof i.width === 'number' && i.width >= 64).sort((a, b) => a.width! - b.width!)
  return (sized[0] ?? images[images.length - 1]).url ?? null
}

export function contextOf(raw: unknown): PlayContext | null {
  const c = raw as { type?: unknown; uri?: unknown } | null | undefined
  return c && typeof c.type === 'string' && typeof c.uri === 'string' ? { type: c.type, uri: c.uri } : null
}

const RANK: Record<Play['origin'], number> = { history: 3, recent: 2, live: 1 }
const SAME_PLAY_MS = 90_000
const DAY = 86_400_000

const externalIdOf = (p: Play) => `${p.origin}:${p.uri}:${p.endAt.toISOString()}`

export function playToEvent(p: Play): NewEvent {
  return {
    source: 'spotify',
    kind: 'play',
    startAt: new Date(p.endAt.getTime() - p.msPlayed),
    endAt: p.endAt,
    externalId: externalIdOf(p),
    data: {
      origin: p.origin, uri: p.uri, type: p.type, name: p.name, artists: p.artists, album: p.album,
      msPlayed: p.msPlayed, msPlayedEstimated: p.msPlayedEstimated ?? false,
      albumId: p.art?.albumId ?? null, albumImage: p.art?.albumImage ?? null,
      artistIds: p.art?.artistIds ?? [], context: p.art?.context ?? null,
      ...p.extra,
    },
  }
}

/**
 * Two records of the same play: same track and, from different sources, ending within 90 s.
 * Within one source (e.g. two export rows) only an identical end time is a duplicate: a short song
 * replayed back to back is two real plays.
 */
const same = (a: Play, b: Play) => a.uri === b.uri && (a.origin === b.origin
  ? a.endAt.getTime() === b.endAt.getTime()
  : Math.abs(a.endAt.getTime() - b.endAt.getTime()) <= SAME_PLAY_MS)

export function reconcilePlays(
  existing: (Play & { externalId: string })[],
  incoming: Play[],
): { save: Play[]; removeExternalIds: string[] } {
  // Highest rank first, so a later lower-ranked duplicate is the one dropped.
  const sorted = [...incoming].sort((a, b) => RANK[b.origin] - RANK[a.origin])
  const accepted: Play[] = []
  for (const play of sorted) {
    if (!accepted.some(a => same(a, play))) accepted.push(play)
  }

  const byUri = new Map<string, (Play & { externalId: string })[]>()
  for (const e of existing) byUri.set(e.uri, [...(byUri.get(e.uri) ?? []), e])

  const save: Play[] = []
  const remove = new Set<string>()
  for (const play of accepted) {
    const matches = (byUri.get(play.uri) ?? []).filter(e => same(e, play))
    if (matches.some(m => RANK[m.origin] >= RANK[play.origin])) continue
    matches.forEach(m => remove.add(m.externalId))
    save.push(play)
  }
  save.sort((a, b) => a.endAt.getTime() - b.endAt.getTime())
  return { save, removeExternalIds: [...remove] }
}

function eventToPlay(e: { externalId: string; endAt: Date | null; startAt: Date; data: Record<string, unknown> }): Play & { externalId: string } {
  const d = e.data as Record<string, unknown>
  return {
    externalId: e.externalId,
    origin: d.origin as Play['origin'],
    uri: String(d.uri),
    type: d.type as Play['type'],
    name: String(d.name ?? ''),
    artists: (d.artists as Play['artists']) ?? [],
    album: (d.album as string | null) ?? null,
    endAt: e.endAt ?? e.startAt,
    msPlayed: Number(d.msPlayed ?? 0),
  }
}

let saving: Promise<unknown> = Promise.resolve()

/** Serialised: the live and recent jobs can fire in the same second, and each reads before it writes. */
export function savePlays(db: Db, incoming: Play[]): Promise<{ saved: number; replaced: number }> {
  const run = saving.then(() => savePlaysNow(db, incoming))
  saving = run.catch(() => {})
  return run
}

async function savePlaysNow(db: Db, incoming: Play[]): Promise<{ saved: number; replaced: number }> {
  if (!incoming.length) return { saved: 0, replaced: 0 }
  const times = incoming.map(p => p.endAt.getTime())
  const rows = await listEvents(db, {
    from: new Date(Math.min(...times) - DAY),
    to: new Date(Math.max(...times) + DAY),
    sources: ['spotify'],
  })
  const existing = rows.filter(r => r.kind === 'play').map(eventToPlay)
  const { save, removeExternalIds } = reconcilePlays(existing, incoming)
  const replaced = await deleteEvents(db, 'spotify', removeExternalIds)
  await upsertEvents(db, save.map(playToEvent))
  return { saved: save.length, replaced }
}
