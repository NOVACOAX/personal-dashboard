import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { eq } from 'drizzle-orm'
import { unzipSync } from 'fflate'
import type { Db } from '../../db/client'
import { importFile } from '../../db/schema'
import { localDate } from '../../lib/dates'
import { getSetting, setSetting } from '../../settings/store'
import { putSnapshot } from '../../snapshots/store'
import { type Play, savePlays } from './plays'

export type ExtendedRow = {
  ts: string
  ms_played: number
  master_metadata_track_name: string | null
  master_metadata_album_artist_name: string | null
  master_metadata_album_album_name: string | null
  spotify_track_uri: string | null
  episode_name: string | null
  episode_show_name: string | null
  spotify_episode_uri: string | null
  [k: string]: unknown
}

type FileStatus = 'imported' | 'duplicate-file' | 'stored-raw' | 'ignored'
type FileResult = { filename: string; status: FileStatus; plays?: { saved: number; replaced: number }; skippedRows?: number }

const HISTORY_FILE = /^Streaming_History_(Audio|Video)_.*\.json$/
const BATCH = 5000
// Copied onto each play; ip_addr and other identifying fields are deliberately left out.
const EXTRA_KEYS = ['platform', 'reason_start', 'reason_end', 'shuffle', 'skipped', 'offline', 'incognito_mode', 'conn_country'] as const

export function historyRowToPlay(row: ExtendedRow): Play {
  const track = row.master_metadata_track_name
  const artist = row.master_metadata_album_artist_name
  const isEpisode = !row.spotify_track_uri && Boolean(row.spotify_episode_uri)
  const uri = row.spotify_track_uri ?? row.spotify_episode_uri ?? `local:${track}:${artist}`
  const extra: Record<string, unknown> = {}
  for (const k of EXTRA_KEYS) if (row[k] !== undefined) extra[k] = row[k]
  return {
    origin: 'history',
    uri,
    type: row.spotify_track_uri ? 'track' : isEpisode ? 'episode' : 'local',
    name: (isEpisode ? row.episode_name : track) ?? '',
    artists: [{ name: (isEpisode ? row.episode_show_name : artist) ?? '' }],
    album: isEpisode ? row.episode_show_name : row.master_metadata_album_album_name,
    endAt: new Date(row.ts),
    msPlayed: row.ms_played,
    extra,
  }
}

/** Rows with no track, episode or local-file name (e.g. audiobook chapters, broken rows) can't be shown as plays. */
const playable = (r: ExtendedRow) => Boolean(r.spotify_track_uri || r.spotify_episode_uri || r.master_metadata_track_name)

function expand(files: { filename: string; bytes: Uint8Array }[]) {
  const out: { filename: string; bytes: Uint8Array }[] = []
  for (const f of files) {
    if (!f.filename.toLowerCase().endsWith('.zip')) {
      out.push({ filename: basename(f.filename), bytes: f.bytes })
      continue
    }
    const entries = unzipSync(f.bytes)
    for (const [path, bytes] of Object.entries(entries)) {
      if (path.endsWith('/') || path.includes('__MACOSX')) continue
      out.push({ filename: basename(path), bytes })
    }
  }
  return out
}

export async function importSpotifyFiles(
  db: Db,
  files: { filename: string; bytes: Uint8Array }[],
  storeDir: string,
): Promise<{ files: FileResult[] }> {
  const results: FileResult[] = []
  const today = localDate(new Date())
  for (const { filename, bytes } of expand(files)) {
    if (!filename.toLowerCase().endsWith('.json')) {
      results.push({ filename, status: 'ignored' })
      continue
    }
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const [seen] = await db.select({ id: importFile.id }).from(importFile).where(eq(importFile.sha256, sha256))
    if (seen) {
      results.push({ filename, status: 'duplicate-file' })
      continue
    }
    const dir = join(storeDir, 'spotify')
    await mkdir(dir, { recursive: true })
    const storedPath = join(dir, `${sha256}.json`)
    await writeFile(storedPath, bytes)
    const parsed = JSON.parse(Buffer.from(bytes).toString('utf8'))

    let result: FileResult
    if (HISTORY_FILE.test(filename) && Array.isArray(parsed)) {
      const rows = parsed as ExtendedRow[]
      const usable = rows.filter(playable)
      const totals = { saved: 0, replaced: 0 }
      for (let i = 0; i < usable.length; i += BATCH) {
        const r = await savePlays(db, usable.slice(i, i + BATCH).map(historyRowToPlay))
        totals.saved += r.saved
        totals.replaced += r.replaced
      }
      result = { filename, status: 'imported', plays: totals, skippedRows: rows.length - usable.length }
    } else {
      await putSnapshot(db, { source: 'spotify', kind: `account:${filename}`, takenOn: today, data: parsed })
      result = { filename, status: 'stored-raw' }
    }
    await db.insert(importFile).values({ source: 'spotify', filename, sha256, sizeBytes: bytes.byteLength, storedPath, result })
    results.push(result)
  }
  return { files: results }
}

export type ImportProgress = { state: 'running' | 'done' | 'failed'; startedAt: string; finishedAt?: string; result?: unknown; error?: string }
const STALE_MS = 3 * 3_600_000

/**
 * Start an import and return at once; progress is kept in setting `spotify.import` for Settings to
 * poll. A big export can take minutes, longer than a browser or proxy will wait for one request.
 * `done` resolves when it finishes (for tests and logging); it never rejects.
 */
export async function startSpotifyImport(db: Db, files: { filename: string; bytes: Uint8Array }[], storeDir: string): Promise<{ done: Promise<void> }> {
  const current = await getSetting<ImportProgress>(db, 'spotify.import')
  if (current?.state === 'running' && Date.now() - Date.parse(current.startedAt) < STALE_MS) throw new Error('an import is already running')
  const startedAt = new Date().toISOString()
  await setSetting(db, 'spotify.import', { state: 'running', startedAt } satisfies ImportProgress)
  const done = (async () => {
    await new Promise(r => setTimeout(r, 0))
    try {
      const result = await importSpotifyFiles(db, files, storeDir)
      await setSetting(db, 'spotify.import', { state: 'done', startedAt, finishedAt: new Date().toISOString(), result } satisfies ImportProgress)
    } catch (err) {
      await setSetting(db, 'spotify.import', { state: 'failed', startedAt, finishedAt: new Date().toISOString(), error: err instanceof Error ? err.message : String(err) } satisfies ImportProgress)
    }
  })()
  return { done }
}
