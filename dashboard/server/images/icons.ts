import { mkdir, rename, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import type { Db } from '../db/client'
import { safeFetch, sameSite } from '../lib/safeFetch'
import { getSetting, setSetting } from '../settings/store'

/**
 * App icons and favicons live in their own folder, which the 500 MB image pruning never touches:
 * a Mac app's icon arrives only once from the helper, so it must never be evicted.
 */
export const iconCacheDir = () => process.env.ICON_CACHE_DIR ?? '/data/cache/icons'

export const BUNDLE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/
export const HOST = /^(?=.{1,253}$)([a-z0-9-]+\.)+[a-z]{2,}$/i
export type IconKind = 'app-icon' | 'favicon'
export const isIconKind = (k: string): k is IconKind => k === 'app-icon' || k === 'favicon'
export const validIconId = (kind: IconKind, id: string) => (kind === 'app-icon' ? BUNDLE_ID.test(id) && !id.includes('..') : HOST.test(id))

const MAX_ICON_BYTES = 200 * 1024
const MAX_FETCH_BYTES = 1024 * 1024
const MAX_PAGE_BYTES = 64 * 1024
const SIZE = 128
const RETRY_MS = 7 * 86_400_000
const TIMEOUT_MS = 10_000
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const APPLE_ART = /(^|\.)mzstatic\.com$/i

const exists = (f: string) => stat(f).then(() => true, () => false)
async function writeAtomic(file: string, bytes: Buffer) {
  await mkdir(join(file, '..'), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  await writeFile(tmp, bytes)
  await rename(tmp, file)
}

/** Mac app icons from a helper upload: at most 20, each a PNG of at most 200 KB; anything else is dropped. */
export async function saveAppIcons(icons: Record<string, string>, dir = iconCacheDir()): Promise<{ saved: number; dropped: number }> {
  let saved = 0
  let dropped = 0
  for (const [id, b64] of Object.entries(icons).slice(0, 20)) {
    const bytes = Buffer.from(b64, 'base64')
    const ok = validIconId('app-icon', id) && bytes.length <= MAX_ICON_BYTES && bytes.subarray(0, 8).equals(PNG_MAGIC)
      && await sharp(bytes).metadata().then(m => m.format === 'png', () => false)
    if (!ok) {
      dropped++
      continue
    }
    await writeAtomic(join(dir, `app-${id}.png`), bytes)
    saved++
  }
  dropped += Math.max(0, Object.keys(icons).length - 20)
  return { saved, dropped }
}

/** The largest PNG inside a .ico file (modern favicons store PNGs); null for old bitmap-only icons. */
function pngFromIco(buf: Buffer): Buffer | null {
  if (buf.length < 6 || buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) return null
  const count = buf.readUInt16LE(4)
  let best: Buffer | null = null
  for (let i = 0; i < count; i++) {
    const at = 6 + i * 16
    if (at + 16 > buf.length) break
    const size = buf.readUInt32LE(at + 8)
    const offset = buf.readUInt32LE(at + 12)
    const img = buf.subarray(offset, offset + size)
    if (img.subarray(0, 8).equals(PNG_MAGIC) && (!best || img.length > best.length)) best = img
  }
  return best
}

/** Redirects stay on the site the URL is on (`github.com` → `www.github.com`, never somewhere else). */
async function fetchBytes(url: string, fetchFn: typeof fetch, max = MAX_FETCH_BYTES): Promise<Buffer | null> {
  try {
    const res = await safeFetch(url, sameSite(new URL(url).hostname), fetchFn, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'User-Agent': 'PersonalDashboard/1.0' } })
    if (!res.ok) return null
    const buf = Buffer.from(await res.arrayBuffer())
    return buf.length > max ? null : buf
  } catch {
    return null
  }
}

/** Any image sharp can read (PNG, JPEG, GIF, WebP, SVG, or a PNG inside an .ico) as a 128 px WebP. */
async function toIcon(buf: Buffer | null): Promise<Buffer | null> {
  if (!buf) return null
  const src = pngFromIco(buf) ?? buf
  try {
    return await sharp(src, { density: 300 }).resize(SIZE, SIZE, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).webp({ quality: 85 }).toBuffer()
  } catch {
    return null
  }
}

/** `<link rel="…icon…" href="…">` in the first 64 KB of a page, bigger icons (apple-touch) first. */
export function iconLinks(html: string, base: string): string[] {
  const out: { url: string; score: number }[] = []
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const rel = /\brel\s*=\s*["']?([^"'>]+)/i.exec(tag)?.[1]?.toLowerCase() ?? ''
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1] ?? /\bhref\s*=\s*([^\s>]+)/i.exec(tag)?.[1]
    if (!href || !rel.split(/\s+/).some(r => r === 'icon' || r === 'apple-touch-icon' || r === 'shortcut')) continue
    try {
      const url = new URL(href.replace(/&amp;/g, '&'), base)
      if (url.protocol !== 'https:') continue
      out.push({ url: url.href, score: rel.includes('apple-touch') ? 2 : /\.svg(\?|$)/i.test(url.pathname) ? 1 : 0 })
    } catch { /* not a URL */ }
  }
  return out.sort((a, b) => b.score - a.score).map(x => x.url)
}

async function findFavicon(domain: string, fetchFn: typeof fetch): Promise<Buffer | null> {
  const direct = await toIcon(await fetchBytes(`https://${domain}/favicon.ico`, fetchFn))
  if (direct) return direct
  const page = await fetchBytes(`https://${domain}/`, fetchFn, 4 * MAX_FETCH_BYTES)
  if (!page) return null
  for (const url of iconLinks(page.subarray(0, MAX_PAGE_BYTES).toString('utf8'), `https://${domain}/`).slice(0, 3)) {
    const icon = await toIcon(await fetchBytes(url, fetchFn))
    if (icon) return icon
  }
  return null
}

type Opts = { dir?: string; fetchFn?: typeof fetch; now?: () => Date }

/**
 * An app icon (the Mac helper's PNG, else the iPhone App Store artwork) or a site's favicon, cached in the icon
 * folder. Null means "show a letter tile"; a failed fetch is remembered in `screentime.iconMisses` for 7 days.
 */
export async function getIcon(db: Db, kind: IconKind, id: string, opts: Opts = {}): Promise<{ file: string; contentType: string } | null> {
  const { dir = iconCacheDir(), fetchFn = fetch, now = () => new Date() } = opts
  if (!validIconId(kind, id)) return null
  const prefix = kind === 'app-icon' ? 'app' : 'favicon'
  if (kind === 'app-icon') {
    const mac = join(dir, `app-${id}.png`)
    if (await exists(mac)) return { file: mac, contentType: 'image/png' }
  }
  const cached = join(dir, `${prefix}-${id}.webp`)
  if (await exists(cached)) return { file: cached, contentType: 'image/webp' }

  const missKey = `${kind === 'app-icon' ? 'app' : 'favicon'}:${id}`
  const misses = (await getSetting<Record<string, string>>(db, 'screentime.iconMisses')) ?? {}
  if (misses[missKey] && now().getTime() - Date.parse(misses[missKey]) < RETRY_MS) return null

  let icon: Buffer | null = null
  if (kind === 'app-icon') {
    const art = (await getSetting<Record<string, string>>(db, 'screentime.appArt'))?.[id]
    let url: URL | null = null
    try { url = art ? new URL(art) : null } catch { url = null }
    // Only Apple's artwork host: a stored URL must never turn this into a fetch-anything proxy.
    if (!url || url.protocol !== 'https:' || !APPLE_ART.test(url.hostname)) return null
    icon = await toIcon(await fetchBytes(url.href, fetchFn))
  } else {
    icon = await findFavicon(id, fetchFn)
  }

  if (!icon) {
    await setSetting(db, 'screentime.iconMisses', { ...misses, [missKey]: now().toISOString() })
    return null
  }
  await writeAtomic(cached, icon)
  if (misses[missKey]) {
    const { [missKey]: _, ...rest } = misses
    await setSetting(db, 'screentime.iconMisses', rest)
  }
  return { file: cached, contentType: 'image/webp' }
}
