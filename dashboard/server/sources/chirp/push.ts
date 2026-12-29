import { readFile } from 'node:fs/promises'
import { eq, inArray } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { book, bookHighlight, bookNote, journalLink } from '../../db/schema'
import { getCachedImage, imageCacheDir } from '../../images/cache'
import { type ImageKind, imageFetcher } from '../../images/sources'
import { defineJob, runJob } from '../../jobs/runner'
import { NOT_CONFIGURED, getSourceConfig } from '../../lib/sourceConfig'
import { getSetting, setSetting } from '../../settings/store'
import { type ChirpClient, type ChirpConfig, ChirpError, openChirp } from './client'
import { type JournalCipher, md5Hex } from './crypto'
import { type BookItem, allocateEntryId, bookEntry, effectiveJournal } from './entry'

// Keeps Chirp Journal in step with the book notes and highlights whose switch is on (spec §4): new ones become
// entries, edits re-put the same entry, switched-off or deleted ones become tombstones. An entry changed in Chirp
// is never written again.

export const PUSH_CURSOR = 'chirp.pushCursor'

type LinkRow = typeof journalLink.$inferSelect
type Item = { kind: 'note' | 'highlight'; id: number; bookId: number; deleted: boolean; journal: boolean | null; entry: BookItem }
type BookInfo = { title: string; coverRef: string | null; journalAuto: boolean }

/** A book's cover as image-cache kind and id (the same image the book page shows), from `cover_ref`. */
function coverSource(ref: string | null): { kind: ImageKind; id: string } | null {
  const [kind, id] = (ref ?? '').split(':')
  if (!id) return null
  if (kind === 'kavita') return { kind: 'kavita-series', id }
  if (kind === 'kavita-volume') return { kind: 'kavita-volume', id }
  if (kind === 'file') return { kind: 'book-file', id }
  if (kind === 'openlibrary') return { kind: 'openlibrary', id }
  return null
}

/** The cached cover's bytes (fetched into the cache on a miss), or null for a book without one. */
async function cachedCover(db: Db, ref: string | null, fetchFn: typeof fetch): Promise<Buffer | null> {
  const src = coverSource(ref)
  if (!src) return null
  const fetcher = await imageFetcher(db, src.kind, src.id, fetchFn)
  const { file } = await getCachedImage({ dir: imageCacheDir(), key: `${src.kind}/${src.id}`, fetcher })
  return readFile(file)
}

class KeyRefused extends Error {
  // "HTTP 401" lets Settings read it as a key that stopped working, with its Reconnect link.
  constructor() { super('HTTP 401: key refused: Chirp turned the API key down (deleted on its web page?); make a new one and paste it in Settings') }
}

/** A short reason kept on the link ("Not sent yet" shows it); never any entry text. */
const reasonOf = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 300)

/**
 * Marks links whose entry was changed in Chirp: a record of theirs listed with an `updatedAt` other than the ones the
 * dashboard sent (its last answered put, or one whose answer never came back). Only ids and times are read, nothing
 * is decrypted.
 */
async function noticeEditsInChirp(db: Db, client: ChirpClient, cipher: JournalCipher): Promise<number> {
  const links = await db.select().from(journalLink).where(inArray(journalLink.state, ['sent', 'removed', 'pending']))
  const byRecord = new Map(links.filter(l => l.pushedAt || l.attemptAt).map(l => [cipher.recordId(l.entryId), l]))
  const ours = (l: LinkRow, updatedAt: number) => updatedAt === l.pushedAt?.getTime() || updatedAt === l.attemptAt?.getTime()
  let cursor = (await getSetting<string>(db, PUSH_CURSOR)) ?? undefined
  let marked = 0
  for (;;) {
    let page: Awaited<ReturnType<ChirpClient['listRecords']>>
    try {
      page = await client.listRecords(cursor)
    } catch (err) {
      if (err instanceof ChirpError && err.status === 410 && cursor !== undefined) {
        cursor = undefined
        continue
      }
      throw err
    }
    for (const r of page.records) {
      const link = byRecord.get(r.id)
      if (link && !ours(link, r.updatedAt)) {
        await db.update(journalLink).set({ state: 'edited-in-chirp', error: null }).where(eq(journalLink.id, link.id))
        byRecord.delete(r.id)
        marked++
      }
    }
    cursor = page.cursor ?? cursor
    if (!page.more) break
  }
  if (cursor !== undefined) await setSetting(db, PUSH_CURSOR, cursor)
  return marked
}

/** Every note and highlight, deleted ones too, with their book. */
async function loadItems(db: Db): Promise<{ items: Map<string, Item>; books: Map<number, BookInfo> }> {
  const books = new Map((await db.select({ id: book.id, title: book.title, coverRef: book.coverRef, journalAuto: book.journalAuto }).from(book)).map(b => [b.id, b]))
  const items = new Map<string, Item>()
  for (const n of await db.select().from(bookNote)) {
    items.set(`note:${n.id}`, { kind: 'note', id: n.id, bookId: n.bookId, deleted: n.deletedAt !== null, journal: n.journal, entry: { kind: 'note', text: n.text, createdAt: n.createdAt } })
  }
  for (const h of await db.select().from(bookHighlight)) {
    items.set(`highlight:${h.id}`, {
      kind: 'highlight', id: h.id, bookId: h.bookId, deleted: h.deletedAt !== null, journal: h.journal,
      entry: { kind: 'highlight', quote: h.quote, note: h.note, page: h.page, chapter: h.chapter, createdAt: h.createdAt },
    })
  }
  return { items, books }
}

/** The time an entry id stands for (Chirp ids are microseconds since the epoch). */
const timeOfEntryId = (id: string) => new Date(Math.floor(Number(id) / 1000))

export type PushDeps = {
  /** The cover's bytes for a book's `cover_ref`, or null; tests pass their own. */
  cover?: (coverRef: string, db: Db, fetchFn: typeof fetch) => Promise<Buffer | null>
}

export async function pushJournal(db: Db, fetchFn: typeof fetch, now: () => Date, deps: PushDeps = {}): Promise<Record<string, unknown>> {
  const cfg = await getSourceConfig<ChirpConfig>(db, 'chirp')
  if (!cfg?.apiKey) return NOT_CONFIGURED
  const stats = { created: 0, updated: 0, removed: 0, refused: 0, failed: 0 }
  try {
    const { client, cipher } = await openChirp(cfg, fetchFn)
    stats.refused += await noticeEditsInChirp(db, client, cipher)
    const { items, books } = await loadItems(db)
    const links = new Map((await db.select().from(journalLink)).map(l => [`${l.itemKind}:${l.itemId}`, l]))

    // Covers once per book per run, and each media file checked or uploaded once.
    const covers = new Map<number, Promise<{ bytes: Buffer; md5: string } | null>>()
    const coverOf = (bookId: number, ref: string | null) => {
      if (!covers.has(bookId)) {
        covers.set(bookId, (async () => {
          if (!ref) return null
          const bytes = deps.cover ? await deps.cover(ref, db, fetchFn) : await cachedCover(db, ref, fetchFn)
          return bytes ? { bytes, md5: md5Hex(bytes) } : null
        })())
      }
      return covers.get(bookId)!
    }
    const uploaded = new Set<string>()
    const ensureMedia = async (cover: { bytes: Buffer; md5: string }) => {
      const id = cipher.mediaId(cover.md5)
      if (uploaded.has(id)) return
      if (!(await client.hasMedia(id))) await client.putMedia(id, cipher.encryptMedia(cover.bytes), cipher.sealText(cover.md5))
      uploaded.add(id)
    }

    /**
     * This put's `updatedAt`. A new entry takes the time now. A change to one already sent takes 1 ms after the
     * dashboard's own last copy, not the time now: Chirp (server and phones alike) keeps the copy with the later
     * `updatedAt`, so a phone edit made since then, even one not synced yet, stays newer and wins. Its put then
     * marks the link edited in Chirp, instead of the dashboard's copy overwriting it.
     */
    const putTime = (link: LinkRow) => {
      const last = Math.max(link.pushedAt?.getTime() ?? 0, link.attemptAt?.getTime() ?? 0)
      return new Date(last ? last + 1 : now().getTime())
    }
    /**
     * Puts a record; false when Chirp holds a newer copy, or the entry is now in the vault (403 locked): the user took
     * it over in Chirp, so the link is edited in Chirp. The time is saved first, in case the answer never comes.
     */
    const put = async (link: LinkRow, at: Date, payload: unknown): Promise<boolean> => {
      const id = cipher.recordId(link.entryId)
      await db.update(journalLink).set({ attemptAt: at }).where(eq(journalLink.id, link.id))
      let stored: boolean
      try {
        ;({ stored } = await client.putRecord(id, at.getTime(), cipher.sealRecord(id, Buffer.from(JSON.stringify(payload)))))
      } catch (err) {
        if (!(err instanceof ChirpError && err.status === 403 && err.code === 'locked')) throw err
        stored = false
      }
      if (!stored) {
        await db.update(journalLink).set({ state: 'edited-in-chirp', error: null }).where(eq(journalLink.id, link.id))
        stats.refused++
      }
      return stored
    }

    // Items with a switch, and links whose item is gone with its book.
    const keys = new Set([...items.keys(), ...links.keys()])
    for (const key of keys) {
      const item = items.get(key)
      let link = links.get(key)
      if (link?.state === 'edited-in-chirp') continue
      const b = item ? books.get(item.bookId) : undefined
      const want = Boolean(item && b && !item.deleted && effectiveJournal(item, b))
      try {
        if (want) {
          const it = item!, bk = b!
          if (!link) {
            const entryId = await allocateEntryId(db, it.entry.createdAt)
            ;[link] = await db.insert(journalLink).values({ itemKind: it.kind, itemId: it.id, entryId, state: 'pending' }).returning()
          }
          const cover = await coverOf(it.bookId, bk.coverRef)
          const coverRef = cover ? { name: `book-cover-${cover.md5}.webp`, md5: cover.md5 } : null
          const draft = bookEntry({ entryId: link!.entryId, book: { title: bk.title }, item: it.entry, cover: coverRef, updatedAt: now() })
          if (link!.state === 'sent' && link!.signature === draft.signature) continue
          // The cover first: a phone must never see an entry before its media.
          if (cover) await ensureMedia(cover)
          const at = putTime(link!)
          const { payload, signature } = bookEntry({ entryId: link!.entryId, book: { title: bk.title }, item: it.entry, cover: coverRef, updatedAt: at })
          const was = link!.state
          if (!(await put(link!, at, payload))) continue
          await db.update(journalLink).set({ state: 'sent', signature, coverHash: cover?.md5 ?? null, pushedAt: at, attemptAt: null, error: null }).where(eq(journalLink.id, link!.id))
          if (was === 'sent') stats.updated++
          else stats.created++
        } else if (link && (link.state === 'sent' || (link.state === 'pending' && (link.pushedAt || link.attemptAt)))) {
          const at = putTime(link)
          const entry: BookItem = item?.entry ?? { kind: 'note', text: '', createdAt: timeOfEntryId(link.entryId) }
          const { payload } = bookEntry({ entryId: link.entryId, book: { title: '' }, item: entry, cover: null, updatedAt: at, deletedAt: at })
          if (!(await put(link, at, payload))) continue
          await db.update(journalLink).set({ state: 'removed', signature: null, pushedAt: at, attemptAt: null, error: null }).where(eq(journalLink.id, link.id))
          stats.removed++
        } else if (link && link.state === 'pending') {
          // Never reached Chirp: nothing to take back. The id is kept for when it is switched on again.
          await db.update(journalLink).set({ state: 'removed', error: null }).where(eq(journalLink.id, link.id))
        }
      } catch (err) {
        if (err instanceof ChirpError && err.status === 401) throw new KeyRefused()
        stats.failed++
        if (link) await db.update(journalLink).set({ error: reasonOf(err), ...(want && link.state !== 'sent' ? { state: 'pending' } : {}) }).where(eq(journalLink.id, link.id))
      }
    }
  } catch (err) {
    if (err instanceof ChirpError && err.status === 401) throw new KeyRefused()
    throw err
  }
  return stats
}

export function makeChirpPush(deps: PushDeps = {}) {
  return defineJob({
    name: 'chirp-push',
    cron: '*/5 * * * *',
    run: ({ db, fetch, now }) => pushJournal(db, fetch, now, deps),
  })
}

export const chirpPush = makeChirpPush()

let again = false
let looping = false

/**
 * Runs the push in the background, straight after a switch or an edit (a route doesn't wait for it). A change
 * made while a push is running gets one more run when it ends, so it never waits for the next five minutes.
 */
export function pushJournalSoon(db: Db): void {
  again = true
  if (looping) return
  looping = true
  void (async () => {
    try {
      while (again) {
        again = false
        // Without Chirp there is nothing to do, and no job run worth recording.
        if (!(await getSourceConfig(db, 'chirp'))) break
        await runJob(db, chirpPush)
      }
    } catch {
      // runJob records its own failures; a database error here must not become an unhandled rejection.
    } finally {
      looping = false
    }
  })()
}
