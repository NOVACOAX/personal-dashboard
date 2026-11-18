import type { NewEvent } from '../../events/store'
import type { ImmichAsset } from './client'

/** Video length in seconds. Immich 3.1 sends milliseconds as a number; older versions sent "H:MM:SS.ffffff". */
export function parseDuration(d: number | string | null | undefined): number {
  if (d === null || d === undefined || d === '') return 0
  if (typeof d === 'number') return Number.isFinite(d) ? d / 1000 : 0
  const [h, m, s] = String(d).split(':').map(Number)
  return (h || 0) * 3600 + (m || 0) * 60 + (s || 0)
}

/**
 * One photo or video. People are stored by id only: names live in the daily people snapshot,
 * so naming a face later shows up everywhere without re-collecting photos.
 */
export function assetToEvent(a: ImmichAsset): NewEvent {
  const startAt = new Date(a.fileCreatedAt)
  const isVideo = a.type === 'VIDEO'
  const durationSec = isVideo ? parseDuration(a.duration) : 0
  const exif = a.exifInfo ?? {}
  return {
    source: 'immich',
    kind: isVideo ? 'video' : 'photo',
    startAt,
    endAt: isVideo && durationSec ? new Date(startAt.getTime() + durationSec * 1000) : null,
    externalId: a.id,
    data: {
      assetId: a.id,
      localTime: a.localDateTime ? a.localDateTime.slice(0, 19) : null,
      lat: exif.latitude ?? null,
      lon: exif.longitude ?? null,
      city: exif.city ?? null,
      state: exif.state ?? null,
      country: exif.country ?? null,
      personIds: (a.people ?? []).map(p => p.id),
      isFavorite: a.isFavorite,
      width: a.width ?? null,
      height: a.height ?? null,
      ...(isVideo ? { durationSec } : {}),
    },
  }
}
