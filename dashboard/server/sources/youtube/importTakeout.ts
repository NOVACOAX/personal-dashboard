import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { eq, sql } from 'drizzle-orm'
import { unzipSync } from 'fflate'
import type { Db } from '../../db/client'
import { importFile, youtubeHistory } from '../../db/schema'
import { getSetting, setSetting } from '../../settings/store'
import { deriveFromHistory } from './derive'

type TakeoutEntry = { header?: unknown; title?: unknown; titleUrl?: unknown; subtitles?: { name?: unknown }[]; time?: unknown }
export type TakeoutPlay = { videoId: string; title: string; channel: string | null; at: Date; header: string }

const HISTORY = /(^|\/)history\/watch-history\.json$/i
const BATCH = 5000

function videoIdOf(url: string): string | null {
  try {
    return new URL(url).searchParams.get('v')
  } catch {
    return null
  }
}

/** Every video entry of a Takeout `watch-history.json` (YouTube and YouTube Music), with its header; removed videos are dropped. */
export function parseTakeout(json: unknown): TakeoutPlay[] {
  if (!Array.isArray(json)) return []
  const out: TakeoutPlay[] = []
  for (const e of json as TakeoutEntry[]) {
    if (typeof e?.titleUrl !== 'string' || !e.titleUrl.includes('v=')) continue
    const videoId = videoIdOf(e.titleUrl)
    const at = typeof e.time === 'string' ? new Date(e.time) : null
    if (!videoId || !at || Number.isNaN(at.getTime())) continue
    const title = typeof e.title === 'string' ? e.title.replace(/^Watched /, '') : ''
    const name = e.subtitles?.[0]?.name
    out.push({ videoId, title, channel: typeof name === 'string' ? name.replace(/ - Topic$/, '') : null, at, header: typeof e.header === 'string' ? e.header : 'YouTube' })
  }
  return out
}

/** The history JSON from each upload: a Takeout zip (its `history/watch-history.json`) or the JSON itself. */
function historyFiles(files: { filename: string; bytes: Uint8Array }[]): { filename: string; bytes: Uint8Array }[] {
  const out: { filename: string; bytes: Uint8Array }[] = []
  for (const f of files) {
    if (f.filename.toLowerCase().endsWith('.zip')) {
      const entries = unzipSync(f.bytes, { filter: file => HISTORY.test(file.name) && !file.name.includes('__MACOSX') })
      for (const [path, bytes] of Object.entries(entries)) out.push({ filename: `${f.filename}:${path}`, bytes })
    } else if (f.filename.toLowerCase().endsWith('.json')) {
      out.push(f)
    }
  }
  return out
}

/** Inserts Takeout entries into `youtube_history`; an entry already there (same video and time) is skipped. */
async function storeEntries(db: Db, found: TakeoutPlay[]): Promise<number> {
  let added = 0
  for (let i = 0; i < found.length; i += BATCH) {
    const rows = found.slice(i, i + BATCH).map(p => ({ videoId: p.videoId, at: p.at, title: p.title || null, channel: p.channel, header: p.header }))
    added += (await db.insert(youtubeHistory).values(rows).onConflictDoNothing().returning({ id: youtubeHistory.id })).length
  }
  return added
}

/**
 * Keeps every entry of a Takeout history in `youtube_history` (overlapping exports never duplicate);
 * `youtube-derive` then makes plays (music) and watches of them. A file already imported is skipped.
 */
export async function importYoutube(db: Db, files: { filename: string; bytes: Uint8Array }[], storeDir: string): Promise<{ entries: number; new: number; files: number }> {
  let entries = 0
  let added = 0
  let imported = 0
  for (const { filename, bytes } of historyFiles(files)) {
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const [seen] = await db.select({ id: importFile.id }).from(importFile).where(eq(importFile.sha256, sha256))
    if (seen) continue
    const found = parseTakeout(JSON.parse(Buffer.from(bytes).toString('utf8')))
    const inserted = await storeEntries(db, found)
    entries += found.length
    added += inserted

    const dir = join(storeDir, 'youtube')
    await mkdir(dir, { recursive: true })
    const storedPath = join(dir, `${sha256}.json`)
    await writeFile(storedPath, bytes)
    await db.insert(importFile).values({ source: 'youtube', filename, sha256, sizeBytes: bytes.byteLength, storedPath, result: { entries: found.length, new: inserted } })
    imported++
  }
  return { entries, new: added, files: imported }
}

/** Every stored Takeout file read again into `youtube_history` (the same-file check is bypassed on purpose). */
export async function rereadStoredTakeouts(db: Db): Promise<{ files: number; entries: number; new: number }> {
  const rows = await db.select().from(importFile).where(eq(importFile.source, 'youtube'))
  let entries = 0
  let added = 0
  let files = 0
  for (const r of rows) {
    const raw = await readFile(r.storedPath, 'utf8').catch(() => null)
    if (raw === null) continue
    const found = parseTakeout(JSON.parse(raw))
    entries += found.length
    added += await storeEntries(db, found)
    files++
  }
  return { files, entries, new: added }
}

export type ImportProgress = { state: 'running' | 'done' | 'failed'; startedAt: string; finishedAt?: string; result?: unknown; error?: string }
const STALE_MS = 3 * 3_600_000

/** Runs the import in the background; progress is kept in setting `youtube.import` for Settings to poll. */
export async function startYoutubeImport(db: Db, files: { filename: string; bytes: Uint8Array }[], storeDir: string): Promise<{ done: Promise<void> }> {
  const current = await getSetting<ImportProgress>(db, 'youtube.import')
  if (current?.state === 'running' && Date.now() - Date.parse(current.startedAt) < STALE_MS) throw new Error('an import is already running')
  const startedAt = new Date().toISOString()
  await setSetting(db, 'youtube.import', { state: 'running', startedAt } satisfies ImportProgress)
  const done = (async () => {
    await new Promise(r => setTimeout(r, 0))
    try {
      const result = await importYoutube(db, files, storeDir)
      // Plays and watches from what is known so far; the hourly job picks up the rest as categories arrive.
      await deriveFromHistory(db, new Date())
      await setSetting(db, 'youtube.import', { state: 'done', startedAt, finishedAt: new Date().toISOString(), result } satisfies ImportProgress)
    } catch (err) {
      await setSetting(db, 'youtube.import', { state: 'failed', startedAt, finishedAt: new Date().toISOString(), error: err instanceof Error ? err.message : String(err) } satisfies ImportProgress)
    }
  })()
  return { done }
}
