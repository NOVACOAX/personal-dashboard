import type { BookStatus } from '../../../shared/types/books'

export type NoteBullet = { kind: 'highlight'; quote: string; page: number | null; note: string | null } | { kind: 'note'; text: string }

const CLOSE: Record<string, string> = { '‘': '’', '“': '”', "'": "'", '"': '"' }
/** What may follow the closing quote: a page (`105`, `pg. 105`, `PG 289`, `p105`), a full stop, then `: comment`. */
const TAIL = /^\s*(?:(?:pg|p)\.?\s*)?(\d+)?\s*\.?\s*(?::\s*([\s\S]*))?$/i

/**
 * A bullet from a Notion book page's "Notes" list. `‘quote’ <page> [: comment]` is a highlight; anything else a
 * note. The closing quote is found from the end, so apostrophes inside the quote survive. Empty bullets throw:
 * the snapshot leaves them out.
 */
export function parseNoteBullet(text: string): NoteBullet {
  const t = text.trim()
  if (!t) throw new Error('An empty bullet')
  const close = CLOSE[t[0]!]
  if (close) {
    for (let i = t.length - 1; i > 0; i--) {
      if (t[i] !== close) continue
      const quote = t.slice(1, i).trim()
      const m = TAIL.exec(t.slice(i + 1))
      if (m && quote) return { kind: 'highlight', quote, page: m[1] ? Number(m[1]) : null, note: m[2]?.trim() || null }
    }
  }
  return { kind: 'note', text: t }
}

/** For "is this quote already there": lower case, curly to straight quotes, punctuation and spaces collapsed. */
export function foldQuote(s: string): string {
  return s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

/** '★★★★☆' → 4; no stars → null. */
export function starRating(s: string | null | undefined): number | null {
  const n = [...(s ?? '')].filter(c => c === '★').length
  return n ? Math.min(5, n) : null
}

export const cleanName = (s: string) => s.replace(/<\/?b>/gi, '').trim()
/** `[Paulo Coelho](https://www.goodreads.com/…)` → `Paulo Coelho`. */
export const cleanAuthor = (s: string) => s.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim()

export function statusOf(s: string | null | undefined): BookStatus {
  return s === 'To Read' ? 'want' : s === 'Reading' ? 'reading' : s === 'Read' ? 'finished' : 'not-started'
}
