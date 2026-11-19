import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { eq, sql } from 'drizzle-orm'
import { unzipSync } from 'fflate'
import type { Db } from '../../db/client'
import { importFile } from '../../db/schema'
import { type NewEvent, upsertEvents } from '../../events/store'
import { queryRows } from '../../lib/sql'
import { getSetting, setSetting } from '../../settings/store'

type TakeoutEntry = { header?: unknown; title?: unknown; titleUrl?: unknown; subtitles?: { name?: unknown }[]; time?: unknown }
export type TakeoutPlay = { videoId: string; title: string; channel: string | null; at: Date }

const HISTORY = /(^|\/)history\/watch-history\.json$/i
const BATCH = 5000

function videoIdOf(url: string): string | null {
  try {
    return new URL(url).searchParams.get('v')
  } catch {
    return null
  }
}

/** YouTube Music entries of a Takeout `watch-history.json`; plain YouTube videos and removed ones are dropped. */
export function parseTakeout(json: unknown): TakeoutPlay[] {
  if (!Array.isArray(json)) return []
  const out: TakeoutPlay[] = []
  for (const e of json as TakeoutEntry[]) {
    if (e?.header !== 'YouTube Music' || typeof e.titleUrl !== 'string' || !e.titleUrl.includes('v=')) continue
    const videoId = videoIdOf(e.titleUrl)
    const at = typeof e.time === 'string' ? new Date(e.time) : null
    if (!videoId || !at || Number.isNaN(at.getTime())) continue
    const title = typeof e.title === 'string' ? e.title.replace(/^Watched /, '') : ''
    const name = e.subtitles?.[0]?.name
    out.push({ videoId, title, channel: typeof name === 'string' ? name.replace(/ - Topic$/, '') : null, at })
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

/**
 * Saves YouTube Music plays as `youtube/play` events (`<videoId>:<time>`, so overlapping exports never
 * duplicate). A play's end is its start plus the song's length once `youtube-lengths` has found it.
 */
export async function importYoutube(db: Db, files: { filename: string; bytes: Uint8Array }[], storeDir: string): Promise<{ plays: number; skipped: number; files: number }> {
  let plays = 0
  let skipped = 0
  let imported = 0
  for (const { filename, bytes } of historyFiles(files)) {
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const [seen] = await db.select({ id: importFile.id }).from(importFile).where(eq(importFile.sha256, sha256))
    if (seen) continue
    const parsed = JSON.parse(Buffer.from(bytes).toString('utf8'))
    const found = parseTakeout(parsed)
    skipped += Array.isArray(parsed) ? parsed.length - found.length : 0

    const lengths = new Map((await queryRows<{ id: string; duration_sec: number | null }>(db, sql`
      select id, duration_sec from youtube_video where duration_sec is not null`)).map(r => [r.id, r.duration_sec!]))
    const events: NewEvent[] = found.map((p) => {
      const sec = lengths.get(p.videoId)
      return {
        source: 'youtube', kind: 'play', startAt: p.at,
        endAt: sec === undefined ? null : new Date(p.at.getTime() + sec * 1000),
        externalId: `${p.videoId}:${p.at.toISOString()}`,
        data: { videoId: p.videoId, title: p.title, channel: p.channel },
      }
    })
    let inserted = 0
    for (let i = 0; i < events.length; i += BATCH) inserted += (await upsertEvents(db, events.slice(i, i + BATCH))).inserted
    plays += inserted

    const dir = join(storeDir, 'youtube')
    await mkdir(dir, { recursive: true })
    const storedPath = join(dir, `${sha256}.json`)
    await writeFile(storedPath, bytes)
    await db.insert(importFile).values({ source: 'youtube', filename, sha256, sizeBytes: bytes.byteLength, storedPath, result: { plays: inserted, found: found.length } })
    imported++
  }
  return { plays, skipped, files: imported }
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
      await setSetting(db, 'youtube.import', { state: 'done', startedAt, finishedAt: new Date().toISOString(), result } satisfies ImportProgress)
    } catch (err) {
      await setSetting(db, 'youtube.import', { state: 'failed', startedAt, finishedAt: new Date().toISOString(), error: err instanceof Error ? err.message : String(err) } satisfies ImportProgress)
    }
  })()
  return { done }
}
