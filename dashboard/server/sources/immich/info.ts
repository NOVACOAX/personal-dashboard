import type { PhotoInfo } from '../../../shared/types/photos'
import type { ImmichAssetDetail } from './client'
import { parseDuration } from './map'

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : Number.NaN
  return Number.isFinite(n) && n > 0 ? n : null
}
/** 26 → "26", 6.86 → "6.9" */
const short = (n: number) => String(Math.round(n * 10) / 10)

/** "Apple iPhone 15"; the make is left out when the model already starts with it. */
function camera(make: unknown, model: unknown): string | null {
  const mk = text(make)
  const md = text(model)
  if (mk && md) return md.toLowerCase().startsWith(mk.toLowerCase()) ? md : `${mk} ${md}`
  return md ?? mk
}

/** Immich gives "1/120" (a string) or seconds; under a second becomes a fraction, a second or more stays seconds. */
function shutter(v: unknown): string | null {
  if (typeof v === 'string' && /^\d+\/\d+$/.test(v.trim())) return `${v.trim()} s`
  const s = num(v)
  if (s === null) return null
  return s >= 1 ? `${short(s)} s` : `1/${Math.round(1 / s)} s`
}

function exposure(e: NonNullable<ImmichAssetDetail['exifInfo']>): string | null {
  const f = num(e.fNumber)
  const iso = num(e.iso)
  const focal = num(e.focalLength)
  const parts = [f ? `f/${short(f)}` : null, shutter(e.exposureTime), iso ? `ISO ${Math.round(iso)}` : null, focal ? `${short(focal)} mm` : null]
  const kept = parts.filter(Boolean)
  return kept.length ? kept.join(' · ') : null
}

/** "Nairobi, Kenya": city and country; the state stands in when there's no city. */
function place(e: NonNullable<ImmichAssetDetail['exifInfo']>): string | null {
  const parts = [text(e.city) ?? text(e.state), text(e.country)].filter(Boolean)
  return parts.length ? parts.join(', ') : null
}

/** The viewer's info for one asset. Missing EXIF gives nulls; never throws. */
export function photoInfoFrom(a: ImmichAssetDetail): PhotoInfo {
  const e = a.exifInfo ?? {}
  const isVideo = a.type === 'VIDEO'
  return {
    id: a.id,
    isVideo,
    takenAt: a.fileCreatedAt,
    fileName: text(a.originalFileName) ?? '',
    width: num(e.exifImageWidth) ?? num(a.width),
    height: num(e.exifImageHeight) ?? num(a.height),
    sizeBytes: num(e.fileSizeInByte),
    place: place(e),
    camera: camera(e.make, e.model),
    lens: text(e.lensModel),
    exposure: exposure(e),
    people: (a.people ?? []).flatMap(p => (text(p.name) ? [{ id: p.id, name: p.name.trim() }] : [])),
    durationSec: isVideo ? parseDuration(a.duration) || null : null,
  }
}
