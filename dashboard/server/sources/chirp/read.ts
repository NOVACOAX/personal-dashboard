import { and, eq } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { event, journalLink } from '../../db/schema'
import { type NewEvent, deleteEvents, upsertEvents } from '../../events/store'
import { defineJob } from '../../jobs/runner'
import { NOT_CONFIGURED, getSourceConfig } from '../../lib/sourceConfig'
import { getSetting, setSetting } from '../../settings/store'
import { type ChirpClient, type ChirpConfig, type ChirpRecord, ChirpError, openChirp } from './client'
import type { JournalCipher } from './crypto'
import { type ChirpEntry, firstLine, parsePayload } from './entry'

export const CHIRP_CURSOR = 'chirp.cursor'
/** When everything was last listed. A key without records:read-locked never sees an entry move into the vault (Chirp
 * leaves locked records out of its list), so once a day the whole journal is listed and rows it no longer names go. */
export const CHIRP_FULL_LIST = 'chirp.fullListAt'
const FULL_LIST_MS = 24 * 3600_000

/** One decrypted entry per record changed since [since], in change order; records that aren't entries are left out. */
export async function changedEntries(client: ChirpClient, cipher: JournalCipher, since: string | undefined): Promise<{ entries: { record: ChirpRecord; entry: ChirpEntry }[]; cursor: string | undefined; relisted: boolean }> {
  const entries: { record: ChirpRecord; entry: ChirpEntry }[] = []
  let cursor = since
  let relisted = false
  for (;;) {
    let page: Awaited<ReturnType<ChirpClient['listRecords']>>
    try {
      page = await client.listRecords(cursor)
    } catch (err) {
      // The server was reset or restored: read everything again.
      if (err instanceof ChirpError && err.status === 410 && cursor !== undefined) {
        cursor = undefined
        relisted = true
        entries.length = 0
        continue
      }
      throw err
    }
    for (const record of page.records) {
      const entry = openEntry(cipher, record)
      if (entry) entries.push({ record, entry })
    }
    cursor = page.cursor ?? cursor
    if (!page.more) break
  }
  return { entries, cursor, relisted }
}

/** The entry in [record], or null when it isn't one of this journal's entries (as the app's pull decides). */
function openEntry(cipher: JournalCipher, record: ChirpRecord): ChirpEntry | null {
  let payload: unknown
  try {
    payload = JSON.parse(cipher.openRecord(record.id, record.data).toString('utf8'))
  } catch {
    return null // Not ours, or altered.
  }
  const entry = parsePayload(payload)
  // Its id must be the one the server filed it under, so a record can't pose as another entry.
  if (!entry || cipher.recordId(entry.id) !== record.id) return null
  return entry
}

/** Entries that belong on the Timeline: not deleted, not a One-second-a-day clip, not in the vault. */
const shown = (e: ChirpEntry) => !e.deletedAt && e.kind !== 'clip' && !e.vault

/**
 * Mirrors the user's Chirp entries into `event` (`chirp/entry`): time, first line (80 characters at most) and mood,
 * nothing else of the text. Deleted entries (tombstones) remove their row. Only changes since the last cursor are
 * listed; a 410, and the first run of each day, list everything again.
 */
export async function readChirpEntries(db: Db, fetchFn: typeof fetch, now: () => Date = () => new Date()): Promise<Record<string, unknown>> {
  const cfg = await getSourceConfig<ChirpConfig>(db, 'chirp')
  if (!cfg?.apiKey) return NOT_CONFIGURED
  const { client, cipher } = await openChirp(cfg, fetchFn)
  const lastFull = await getSetting<string>(db, CHIRP_FULL_LIST)
  const daily = !lastFull || now().getTime() - Date.parse(lastFull) >= FULL_LIST_MS
  const since = daily ? undefined : (await getSetting<string>(db, CHIRP_CURSOR)) ?? undefined
  const { entries, cursor, relisted } = await changedEntries(client, cipher, since)

  // The latest copy of each entry wins (a list can name an entry once per change).
  const latest = new Map<string, ChirpEntry>()
  for (const { entry } of entries) latest.set(entry.id, entry)
  const mine = new Set((await db.select({ entryId: journalLink.entryId }).from(journalLink)).map(r => r.entryId))

  const upserts: NewEvent[] = []
  const removed: string[] = []
  for (const e of latest.values()) {
    if (!shown(e)) {
      removed.push(e.id)
      continue
    }
    upserts.push({
      source: 'chirp', kind: 'entry', externalId: e.id, startAt: e.timestamp,
      data: { firstLine: firstLine(e.quill), mood: e.mood, fromDashboard: mine.has(e.id) },
    })
  }
  // A full list (the first, or after a 410) names every entry Chirp has: rows for any other entry go too.
  if (since === undefined || relisted) {
    const listed = new Set(upserts.map(u => u.externalId))
    const rows = await db.select({ externalId: event.externalId }).from(event).where(and(eq(event.source, 'chirp'), eq(event.kind, 'entry')))
    removed.push(...rows.map(r => r.externalId).filter(id => !listed.has(id)))
  }
  const gone = removed.length ? await deleteEvents(db, 'chirp', [...new Set(removed)]) : 0
  const { inserted, updated } = await upsertEvents(db, upserts)
  if (cursor !== undefined) await setSetting(db, CHIRP_CURSOR, cursor)
  if (since === undefined) await setSetting(db, CHIRP_FULL_LIST, now().toISOString())
  return { saved: inserted + updated, removed: gone, ...(relisted ? { relisted: true } : {}) }
}

export const chirpEntries = defineJob({
  name: 'chirp-entries',
  cron: '*/15 * * * *',
  runOnBoot: true,
  run: ({ db, fetch, now }) => readChirpEntries(db, fetch, now),
})
