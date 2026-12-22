import { and, eq, isNotNull, like } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { book, bookHighlight } from '../../db/schema'
import { NOT_CONFIGURED, getSourceConfig } from '../../lib/sourceConfig'
import { defineJob } from '../../jobs/runner'
import type { HighlightColor } from '../../../shared/types/books'
import { type KavitaConfig, kavitaClient } from './client'
import { pushJournalSoon } from '../chirp/push'

/** Kavita 0.9.1 `AnnotationDto`, the fields used here (checked against the user's Kavita, `docs/handoff-kavita-check.md`). */
export type AnnotationDto = {
  id: number; xPath: string; endingXPath: string; selectedText: string
  comment?: string | null; commentHtml?: string | null; commentPlainText?: string | null
  chapterTitle?: string | null; pageNumber: number; selectedSlotIndex: number
  chapterId: number; volumeId: number; seriesId: number; libraryId: number
  createdUtc: string; lastModifiedUtc: string
}

/**
 * Kavita's highlight slots → the dashboard's four colours, by nearest colour. The user's slots are Kavita's defaults:
 * 0 cyan, 1 green, 2 yellow, 3 orange, 4 magenta. Hearth writes the inverse (amber 2, green 1, pink 4, blue 0).
 */
export function slotColor(slot: number): HighlightColor {
  return slot === 0 ? 'blue' : slot === 1 ? 'green' : slot === 4 ? 'pink' : 'amber'
}

const utc = (s: string) => new Date(/(Z|[+-]\d\d:?\d\d)$/.test(s) ? s : `${s}Z`)
const blank = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null)
/** Kavita's `comment` is its editor's JSON (a Quill delta); the plain text is in `commentPlainText`. */
function noteOf(a: AnnotationDto): string | null {
  const plain = blank(a.commentPlainText)
  if (plain) return plain
  const c = blank(a.comment)
  return c && !c.startsWith('{') ? c : null
}

export type KavitaHighlightRow = {
  bookId: number; quote: string; page: number; chapter: string | null; color: HighlightColor; note: string | null; sourceId: string; createdAt: Date
}

/** Kavita annotations → `book_highlight` rows. Kavita's page is a 0-based index; the dashboard shows it from 1. */
export function annotationsToHighlights(list: AnnotationDto[], bookFor: (seriesId: number, chapterId: number) => number | null): KavitaHighlightRow[] {
  const out: KavitaHighlightRow[] = []
  for (const a of list) {
    const bookId = bookFor(a.seriesId, a.chapterId)
    if (bookId === null) continue
    out.push({
      bookId, quote: a.selectedText, page: a.pageNumber + 1, chapter: blank(a.chapterTitle), color: slotColor(a.selectedSlotIndex),
      note: noteOf(a), sourceId: `kavita:${a.id}`, createdAt: utc(a.createdUtc),
    })
  }
  return out
}

/** The same rule as `bookOfReadingEvent`: the volume book holding the chapter, else the series' first book. */
async function bookFinder(db: Db): Promise<(seriesId: number, chapterId: number) => number | null> {
  const books = (await db.select({ id: book.id, seriesId: book.kavitaSeriesId, chapterIds: book.kavitaChapterIds, index: book.seriesIndex })
    .from(book).where(isNotNull(book.kavitaSeriesId)))
    .sort((a, b) => (a.index ?? Infinity) - (b.index ?? Infinity) || a.id - b.id)
  return (seriesId, chapterId) => {
    const ofSeries = books.filter(b => b.seriesId === seriesId)
    return (ofSeries.find(b => b.chapterIds?.includes(chapterId)) ?? ofSeries[0])?.id ?? null
  }
}

const same = (r: typeof bookHighlight.$inferSelect, h: KavitaHighlightRow) =>
  r.bookId === h.bookId && r.quote === h.quote && r.page === h.page && r.chapter === h.chapter && r.color === h.color && r.note === h.note

/**
 * Every 10 minutes: Kavita's highlights (made in Kavita's web reader or in Hearth) into the dashboard's book pages.
 * Rows it made are `sourceId 'kavita:<id>'`; it updates them when Kavita's change, soft-deletes them when Kavita's are
 * gone, and never touches other rows. One deleted on the dashboard stays deleted.
 */
export const kavitaAnnotations = defineJob({
  name: 'kavita-annotations',
  cron: '*/10 * * * *',
  async run({ db, fetch }) {
    const cfg = await getSourceConfig<KavitaConfig>(db, 'kavita')
    if (!cfg?.apiKey) return NOT_CONFIGURED
    const list = await kavitaClient(cfg, fetch).annotationsAll()
    const bookFor = await bookFinder(db)
    const rows = annotationsToHighlights(list, bookFor)
    const existing = new Map((await db.select().from(bookHighlight).where(like(bookHighlight.sourceId, 'kavita:%'))).map(r => [r.sourceId!, r]))
    let added = 0
    let updated = 0
    for (const h of rows) {
      const r = existing.get(h.sourceId)
      if (!r) {
        await db.insert(bookHighlight).values(h)
        added++
      } else if (!r.deletedAt && !same(r, h)) {
        await db.update(bookHighlight).set({ bookId: h.bookId, quote: h.quote, page: h.page, chapter: h.chapter, color: h.color, note: h.note }).where(eq(bookHighlight.id, r.id))
        updated++
      }
    }
    const live = new Set(list.map(a => `kavita:${a.id}`))
    let deleted = 0
    // An empty answer while the dashboard holds some is taken as Kavita having a hiccup, not the user deleting them all
    // (a row deleted here never comes back).
    for (const r of list.length === 0 ? [] : existing.values()) {
      if (r.deletedAt || live.has(r.sourceId!)) continue
      await db.update(bookHighlight).set({ deletedAt: new Date() }).where(and(eq(bookHighlight.id, r.id)))
      deleted++
    }
    // Changed highlights may belong in Chirp Journal (their book's switch).
    if (added || updated || deleted) pushJournalSoon(db)
    return { added, updated, deleted, skipped: list.length - rows.length }
  },
})
