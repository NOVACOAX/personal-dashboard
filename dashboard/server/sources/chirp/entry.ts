import { fromLocal } from '../../lib/dates'

// Chirp Journal entries as the app's sync writes them (`SyncRecord.toJson`: `{ format: 2, entry, media }`, the
// entry being `JournalModel.toJson`), read and written by the dashboard. Pure: no database, no network.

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
