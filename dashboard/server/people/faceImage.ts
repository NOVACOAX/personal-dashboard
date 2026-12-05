import { createHash } from 'node:crypto'
import sharp from 'sharp'
import type { Db } from '../db/client'
import { ImageFetchError } from '../images/cache'
import { imageFetcher } from '../images/sources'
import { getSourceConfig } from '../lib/sourceConfig'
import { type ImmichConfig, immichClient } from '../sources/immich/client'
import type { Crop, PhotoPick } from './fields'
import { getPerson } from './store'

// A profile's chosen face, cut from the source at full size (people redesign §5): served as image kind `person-face`
// and sent to Google the same way.

/** `<personId>-<10 hex>` (the image cache takes letters, digits and dashes): the hash follows the pick, so a new crop is a new cached file. */
export function faceKey(personId: number, pick: PhotoPick): string {
  const canon = JSON.stringify([pick.kind, pick.id, pick.crop?.x ?? null, pick.crop?.y ?? null, pick.crop?.w ?? null])
  return `${personId}-${createHash('sha1').update(canon).digest('hex').slice(0, 10)}`
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)

/**
 * The square `crop` names (fractions of the upright image; moved back inside when it runs over), or the centred square
 * without one, at `size`² (at most the square's own size when `upscale` is false).
 */
export async function cropFace(src: Buffer, crop: Crop | undefined, size: number, format: 'webp' | 'jpeg' = 'webp', upscale = true): Promise<Buffer> {
  const upright = await sharp(src).rotate().toBuffer()
  const { width: W = 1, height: H = 1 } = await sharp(upright).metadata()
  let img = sharp(upright)
  let side = Math.min(W, H)
  if (crop) {
    side = clamp(Math.round(crop.w * W), 1, Math.min(W, H))
    img = img.extract({ left: clamp(Math.round(crop.x * W), 0, W - side), top: clamp(Math.round(crop.y * H), 0, H - side), width: side, height: side })
  }
  const out = upscale ? size : Math.min(size, side)
  img = img.resize(out, out, { fit: 'cover' })
  return format === 'jpeg' ? img.jpeg({ quality: 85 }).toBuffer() : img.webp({ quality: 85 }).toBuffer()
}

/** The full image a pick is cut from: Immich's preview for a photo, the face thumbnail, or the contact's own photo. */
export async function sourceBytes(db: Db, pick: PhotoPick, fetchFn: typeof fetch = fetch): Promise<Buffer> {
  let res: Response
  if (pick.kind === 'google-contact') {
    res = await (await imageFetcher(db, 'google-contact', pick.id, fetchFn))()
  } else {
    const cfg = await getSourceConfig<ImmichConfig>(db, 'immich')
    if (!cfg?.apiKey) throw new ImageFetchError(404, 'Immich is not connected')
    const client = immichClient(cfg, fetchFn)
    res = pick.kind === 'immich-asset' ? await client.thumbnail(pick.id, 'preview') : await client.personThumbnail(pick.id)
  }
  if (!res.ok) throw new ImageFetchError(res.status, `Image source returned ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}

/** Image kind `person-face`: only the current crop of a visible profile; anything else is not found. */
export async function personFaceFetcher(db: Db, id: string, fetchFn: typeof fetch = fetch): Promise<() => Promise<Response>> {
  const m = /^(\d+)-[0-9a-f]{10}$/.exec(id)
  const p = m ? await getPerson(db, Number(m[1])) : null
  const pick = p?.photo
  if (!p || p.hiddenAt || !pick?.crop || faceKey(p.id, pick) !== id) throw new ImageFetchError(404, 'No such face')
  return async () => new Response(new Uint8Array(await cropFace(await sourceBytes(db, pick, fetchFn), pick.crop, 512)), { headers: { 'content-type': 'image/webp' } })
}
