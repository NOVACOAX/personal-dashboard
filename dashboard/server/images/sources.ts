import { sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { queryRows } from '../lib/sql'
import { getSourceConfig } from '../lib/sourceConfig'
import { latestSnapshot } from '../snapshots/store'
import { getSetting } from '../settings/store'
import { type ImmichConfig, immichClient } from '../sources/immich/client'
import { type KavitaConfig, kavitaClient } from '../sources/kavita/client'
import { COVER_HEADERS, coverUrl } from '../sources/openlibrary/client'
import type { JellyfinConfig } from '../sources/jellyfin/client'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ImageFetchError } from './cache'
import { hostIn, safeFetch } from '../lib/safeFetch'
import { personFaceFetcher } from '../people/faceImage'

export const IMAGE_KINDS = ['spotify-artist', 'spotify-album', 'spotify-playlist', 'jellyfin', 'jellyfin-series', 'kavita-series', 'kavita-volume', 'book-file', 'youtube-thumb', 'openlibrary', 'immich-person', 'google-contact', 'person-face'] as const
export type ImageKind = typeof IMAGE_KINDS[number]

export const isImageKind = (v: string): v is ImageKind => (IMAGE_KINDS as readonly string[]).includes(v)
/** Ids are safe as a path part; `_` is for YouTube video ids. */
export const IMAGE_ID = /^[A-Za-z0-9_-]{1,64}$/

const TIMEOUT_MS = 15_000

/** JPEG, PNG, WebP or GIF from the first bytes; anything else is not served. */
export function sniffImage(b: Uint8Array): string | null {
  if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'image/jpeg'
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return 'image/png'
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif'
  if (String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'image/webp'
  return null
}
const SPOTIFY_HOSTS = ['scdn.co', 'spotifycdn.com']

/** Only Spotify's own CDN: a tampered snapshot must not turn this into a fetch-anything proxy. */
function spotifyImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  let url: URL
  try { url = new URL(raw) } catch { return null }
  if (url.protocol !== 'https:') return null
  const host = url.hostname.toLowerCase()
  return SPOTIFY_HOSTS.some(h => host === h || host.endsWith(`.${h}`)) ? url.href : null
}

const GOOGLE_PHOTO_HOSTS = ['googleusercontent.com']

/** Only Google's own photo host, over https (the stored contact is Google's answer, but never a fetch-anything proxy). */
function googlePhotoUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  let url: URL
  try { url = new URL(raw) } catch { return null }
  return url.protocol === 'https:' && hostIn(GOOGLE_PHOTO_HOSTS)(url.hostname) ? url.href : null
}

/** How to get one image from its source. Throws `ImageFetchError(404)` when the source can't name it. */
export async function imageFetcher(db: Db, kind: ImageKind, id: string, fetchFn: typeof fetch = fetch): Promise<() => Promise<Response>> {
  switch (kind) {
    case 'spotify-artist': {
      const snap = await latestSnapshot<{ image?: string | null }>(db, 'spotify', `artist:${id}`)
      // An artist from Spotify's top lists may have no artist snapshot of its own yet; the list entry has the image.
      const [top] = snap?.data.image ? [] : await queryRows<{ image: string | null }>(db, sql`
        select a->>'image' as image from snapshot s, jsonb_array_elements(case when jsonb_typeof(s.data) = 'array' then s.data else '[]'::jsonb end) a
        where s.source = 'spotify' and s.kind like 'top-artists:%' and a->>'id' = ${id} and a->>'image' is not null
        order by s.taken_on desc limit 1`)
      const url = spotifyImageUrl(snap?.data.image ?? top?.image)
      if (!url) throw new ImageFetchError(404, 'No image for this artist')
      return () => safeFetch(url, hostIn(SPOTIFY_HOSTS), fetchFn, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    }
    case 'spotify-album': {
      const [row] = await queryRows<{ image: string | null }>(db, sql`
        select data->>'albumImage' as image from event
        where source = 'spotify' and kind = 'play' and data->>'albumId' = ${id} and data->>'albumImage' is not null
        limit 1`)
      // The track playing now may be from an album with no saved play yet.
      const now = row?.image ? null : await getSetting<{ sample?: { art?: { albumId?: string | null; albumImage?: string | null } } | null }>(db, 'spotify.now')
      const live = now?.sample?.art?.albumId === id ? now.sample.art.albumImage : null
      const url = spotifyImageUrl(row?.image ?? live)
      if (!url) throw new ImageFetchError(404, 'No art for this album')
      return () => safeFetch(url, hostIn(SPOTIFY_HOSTS), fetchFn, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    }
    case 'spotify-playlist': {
      const snap = await latestSnapshot<{ id?: string; image?: string | null }[]>(db, 'spotify', 'playlists')
      const p = Array.isArray(snap?.data) ? snap.data.find(x => x?.id === id) : undefined
      const url = spotifyImageUrl(p?.image)
      if (!url) throw new ImageFetchError(404, 'No image for this playlist')
      return () => safeFetch(url, hostIn(SPOTIFY_HOSTS), fetchFn, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    }
    case 'jellyfin': {
      const cfg = await getSourceConfig<JellyfinConfig>(db, 'jellyfin')
      if (!cfg) throw new ImageFetchError(404, 'Jellyfin is not connected')
      const url = `${cfg.baseUrl.replace(/\/$/, '')}/Items/${encodeURIComponent(id)}/Images/Primary?maxWidth=512`
      return () => fetchFn(url, { headers: { Authorization: `MediaBrowser Token="${cfg.apiKey}"` }, signal: AbortSignal.timeout(TIMEOUT_MS) })
    }
    case 'jellyfin-series': {
      const cfg = await getSourceConfig<JellyfinConfig>(db, 'jellyfin')
      if (!cfg) throw new ImageFetchError(404, 'Jellyfin is not connected')
      const base = cfg.baseUrl.replace(/\/$/, '')
      const headers = { Authorization: `MediaBrowser Token="${cfg.apiKey}"` }
      const primary = (itemId: string) => fetchFn(`${base}/Items/${encodeURIComponent(itemId)}/Images/Primary?maxWidth=512`, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) })
      // A series without its own poster falls back to the newest watched episode's image.
      const [ep] = await queryRows<{ item_id: string }>(db, sql`
        select data->>'itemId' as item_id from event
        where source = 'jellyfin' and kind = 'watch' and data->>'seriesId' = ${id} and data->>'itemId' is not null
        order by start_at desc limit 1`)
      return async () => {
        const res = await primary(id)
        return res.ok || !ep ? res : primary(ep.item_id)
      }
    }
    case 'kavita-series': {
      if (!/^\d{1,9}$/.test(id)) throw new ImageFetchError(404, 'Not a Kavita series id')
      const cfg = await getSourceConfig<KavitaConfig>(db, 'kavita')
      if (!cfg?.apiKey) throw new ImageFetchError(404, 'Kavita is not connected')
      return () => kavitaClient(cfg, fetchFn).seriesCover(Number(id))
    }
    case 'kavita-volume': {
      if (!/^\d{1,9}$/.test(id)) throw new ImageFetchError(404, 'Not a Kavita volume id')
      const cfg = await getSourceConfig<KavitaConfig>(db, 'kavita')
      if (!cfg?.apiKey) throw new ImageFetchError(404, 'Kavita is not connected')
      return () => kavitaClient(cfg, fetchFn).volumeCover(Number(id))
    }
    case 'book-file': {
      // A cover saved from the Notion Book Tracker (Notion's file links expire). `id` already matched IMAGE_ID.
      const file = join(process.env.IMPORT_DIR ?? '/data/imports', 'notion', 'covers', id)
      return async () => {
        const bytes = await readFile(file).catch(() => null)
        const type = bytes ? sniffImage(bytes) : null
        if (!bytes || !type) throw new ImageFetchError(404, 'No such cover')
        return new Response(new Uint8Array(bytes), { status: 200, headers: { 'content-type': type } })
      }
    }
    case 'youtube-thumb': {
      // A YouTube video's thumbnail, through the proxy (pages never load third-party images directly).
      if (!/^[A-Za-z0-9_-]{11}$/.test(id)) throw new ImageFetchError(404, 'Not a YouTube video id')
      return () => safeFetch(`https://i.ytimg.com/vi/${id}/mqdefault.jpg`, hostIn(['i.ytimg.com']), fetchFn, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    }
    case 'openlibrary': {
      if (!/^\d{1,12}$/.test(id)) throw new ImageFetchError(404, 'Not an Open Library cover id')
      // default=false: a missing cover is a 404, not Open Library's blank placeholder.
      return () => safeFetch(`${coverUrl(id)}?default=false`, hostIn(['openlibrary.org', 'archive.org']), fetchFn, { headers: COVER_HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) })
    }
    case 'immich-person': {
      const cfg = await getSourceConfig<ImmichConfig>(db, 'immich')
      if (!cfg) throw new ImageFetchError(404, 'Immich is not connected')
      return () => immichClient(cfg, fetchFn).personThumbnail(id)
    }
    case 'person-face':
      return personFaceFetcher(db, id, fetchFn)
    case 'google-contact': {
      // A contact's own photo (Google's generated letter avatars are skipped). `id`: the resource id after `people/`.
      const [row] = await queryRows<{ url: string | null }>(db, sql`
        select (select p->>'url' from jsonb_array_elements(coalesce(data->'photos', '[]'::jsonb)) p
                where coalesce((p->>'default')::boolean, false) = false limit 1) as url
        from contact where resource_name = ${`people/${id}`}`)
      const url = googlePhotoUrl(row?.url)
      if (!url) throw new ImageFetchError(404, 'No photo for this contact')
      return () => safeFetch(url, hostIn(GOOGLE_PHOTO_HOSTS), fetchFn, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    }
  }
}
