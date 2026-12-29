import { createHash } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { event, journalLink } from '../../db/schema'
import { fromLocal, toLocal } from '../../lib/dates'

// Chirp Journal entries as the app's sync writes them (`SyncRecord.toJson`: `{ format: 2, entry, media }`, the
// entry being `JournalModel.toJson`), read and written by the dashboard. Pure but for `allocateEntryId`.

/** What the dashboard reads from an entry. Its text stays in Chirp except the first line (see `firstLine`). */
export type ChirpEntry = {
  id: string
  timestamp: Date
  deletedAt: Date | null
  quill: string | null
  mood: number | null
  labels: string[]
  /** null for a normal entry; 'rant', 'tea', 'nib', 'clip', or a kind a newer app made. */
  kind: string | null
  /** Waiting for the vault or in it (privacyLevel > 0, or a sealed stub). */
  vault: boolean
}

const OFFSET = /(?:Z|[+-]\d{2}:?\d{2})$/i

/**
 * A time the app wrote with Dart's `toIso8601String`: with `Z` or an offset when it had one; without, it is the
 * phone's wall clock, which is home time (Nairobi). Dart writes microseconds; JavaScript keeps milliseconds.
 */
export function parseChirpTime(s: string): Date {
  const t = s.trim()
  if (OFFSET.test(t)) return new Date(t.replace(/(\.\d{3})\d+/, '$1'))
  try {
    return fromLocal(t)
  } catch {
    return new Date(NaN)
  }
}

const time = (v: unknown): Date | null => {
  if (typeof v !== 'string' || !v) return null
  const d = parseChirpTime(v)
  return Number.isNaN(d.getTime()) ? null : d
}

/** The entry in a decrypted record, or null for anything else (let-go, badges, people, vault key, junk). */
export function parsePayload(json: unknown): ChirpEntry | null {
  if (!json || typeof json !== 'object') return null
  const entry = (json as { entry?: unknown }).entry
  if (!entry || typeof entry !== 'object') return null
  const e = entry as Record<string, unknown>
  if (typeof e.id !== 'string' || !e.id) return null
  // The app falls back to lastBackup, then to now; an entry with neither has no place on a timeline.
  const timestamp = time(e.timestamp) ?? time(e.lastBackup) ?? time(e.updatedAt)
  if (!timestamp) return null
  return {
    id: e.id,
    timestamp,
    deletedAt: time(e.deletedAt),
    quill: typeof e.json === 'string' ? e.json : null,
    mood: typeof e.mood === 'number' && Number.isInteger(e.mood) ? e.mood : null,
    labels: Array.isArray(e.labels) ? e.labels.filter((l): l is string => typeof l === 'string') : [],
    kind: typeof e.kind === 'string' ? e.kind : null,
    vault: (typeof e.privacyLevel === 'number' && e.privacyLevel > 0) || typeof e.sealed === 'string',
  }
}

/** The text of a Quill delta, embeds skipped (the app's `plainTextFromDelta`). */
export function plainText(quillJson: string | null): string {
  if (!quillJson) return ''
  try {
    const ops = JSON.parse(quillJson) as unknown
    if (!Array.isArray(ops)) return ''
    return ops.map(op => (op && typeof op === 'object' && typeof (op as { insert?: unknown }).insert === 'string' ? (op as { insert: string }).insert : '')).join('')
  } catch {
    return ''
  }
}

/** The entry's first line, the way the app titles an entry (trimmed text, up to the first line break), cut to [max]. */
export function firstLine(quillJson: string | null, max = 80): string {
  const line = plainText(quillJson).trim().split('\n')[0]!.trim()
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line
}

const MOODS: Record<number, string> = { 1: 'Awful', 2: 'Bad', 3: 'Okay', 4: 'Good', 5: 'Great' }

/** The app's word for a mood score (lib/services/moods.dart), or null for none. */
export function moodLabel(mood: number | null): string | null {
  return mood === null ? null : MOODS[mood] ?? null
}

// ---- Writing: book notes and highlights as entries ----

/** The item's own switch, else the book's: null on the item follows the book. */
export function effectiveJournal(item: { journal: boolean | null }, book: { journalAuto: boolean }): boolean {
  return item.journal ?? book.journalAuto
}

/**
 * A new entry id for an item made at [createdAt]: Chirp's ids are microseconds since the epoch, so this starts at
 * that millisecond and takes the first microsecond no entry has yet (one the dashboard gave out, or one in Chirp),
 * so items made in the same millisecond (an import) never share an id. Kept for good once given.
 */
export async function allocateEntryId(db: Db, createdAt: Date): Promise<string> {
  const start = createdAt.getTime() * 1000
  for (let n = start; ; n++) {
    const id = String(n)
    const [link] = await db.select({ id: journalLink.id }).from(journalLink).where(eq(journalLink.entryId, id)).limit(1)
    if (link) continue
    const [row] = await db.select({ id: event.id }).from(event).where(and(eq(event.source, 'chirp'), eq(event.externalId, id))).limit(1)
    if (!row) return id
  }
}

export type BookItem =
  | { kind: 'note'; text: string; createdAt: Date }
  | { kind: 'highlight'; quote: string; note: string | null; page: number | null; chapter: string | null; createdAt: Date }

export type EntryPayload = { format: 2; entry: Record<string, unknown>; media: Record<string, string> }

type QuillOp = { insert: string; attributes?: Record<string, unknown> }

/** A paragraph per line of [text], ending each line (Quill keeps block attributes on the line's newline). */
function lines(text: string, attributes?: Record<string, unknown>): QuillOp[] {
  const parts = text.replace(/\r\n?/g, '\n').split('\n')
  if (!attributes) return [{ insert: `${parts.join('\n')}\n` }]
  return parts.flatMap(line => [...(line ? [{ insert: line }] : []), { insert: '\n', attributes }])
}

/** The entry's text: the book's title as its first line (so it is the entry's title), then the item. */
function bookText(title: string, item: BookItem): QuillOp[] {
  const ops: QuillOp[] = [{ insert: `${title}\n` }]
  if (item.kind === 'note') return [...ops, ...lines(item.text)]
  ops.push(...lines(item.quote, { blockquote: true }))
  if (item.note) ops.push(...lines(item.note))
  const where = [item.page !== null ? `p. ${item.page}` : null, item.chapter].filter(Boolean).join(' · ')
  if (where) ops.push({ insert: `${where}\n` })
  return ops
}

/** Dart's `toIso8601String` of a local time: the home wall clock with milliseconds and no zone. */
function wallClock(d: Date): string {
  return `${toLocal(d).replace(' ', 'T')}.${String(d.getUTCMilliseconds()).padStart(3, '0')}`
}

/**
 * The Chirp record for a book note or highlight: an entry titled with the book, dated at the item's time, labelled
 * `book` and the book's title, with the cover as its photo. With [deletedAt], a tombstone instead: the id and dates
 * stay and the content goes, as the app's `markDeleted` does. `signature` covers everything but `updatedAt`.
 */
export function bookEntry(input: {
  entryId: string
  book: { title: string }
  item: BookItem
  cover: { name: string; md5: string } | null
  updatedAt: Date
  deletedAt?: Date
}): { payload: EntryPayload; signature: string } {
  const { entryId, book, item, cover, updatedAt, deletedAt } = input
  const dead = Boolean(deletedAt)
  const images = !dead && cover ? [cover.name] : []
  const entry: Record<string, unknown> = {
    id: entryId,
    json: dead ? null : JSON.stringify(bookText(book.title, item)),
    images, videos: [], audio: [],
    labels: dead ? [] : ['book', book.title],
    latitude: null, longitude: null, address: null,
    timestamp: wallClock(item.createdAt),
    favorite: false,
    updatedAt: updatedAt.toISOString(),
    deletedAt: deletedAt ? deletedAt.toISOString() : null,
    mood: null, pinned: false, backgroundId: null, promptId: null, privacyLevel: 0,
    feelings: [], kind: null, people: [], sealed: null, updateDays: [],
  }
  const media: Record<string, string> = !dead && cover ? { [cover.name]: cover.md5 } : {}
  const payload: EntryPayload = { format: 2, entry, media }
  const { updatedAt: _, ...rest } = entry
  const signature = createHash('sha256').update(JSON.stringify({ entry: rest, media })).digest('hex')
  return { payload, signature }
}
