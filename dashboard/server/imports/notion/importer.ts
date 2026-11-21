import { createHash } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { book, bookHighlight, bookNote } from '../../db/schema'
import { fillFromOpenLibrary, foldTitle, foldWords } from '../../books/openLibrary'
import { addHighlight, addNote, createPhysicalBook, getBook } from '../../books/store'
import { fromLocal, localDate } from '../../lib/dates'
import { cleanAuthor, cleanName, foldQuote, parseNoteBullet, starRating, statusOf } from './parse'
import type { NotionSnapshot } from './snapshot'

export type NotionReport = {
  added: string[]; merged: string[]; notes: number; highlights: number
  coversFromOpenLibrary: number; coversFromNotion: number; unknownToOpenLibrary: string[]
}

/** A stable id for a bullet when the snapshot can't name its block: the page id and the folded text. */
export const bulletId = (pageId: string, text: string) => `${pageId}-${createHash('sha1').update(foldQuote(text)).digest('hex').slice(0, 16)}`

type BookRow = typeof book.$inferSelect
const empty = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0)
const matchKey = (title: string, author: string | undefined) => `${foldTitle(title)}|${author ? foldWords(author) : ''}`

/**
 * The Notion Book Tracker into the dashboard (spec "Notion Book Tracker import"). Books match by Notion page id,
 * else by folded title and first author. A field the user edited stays; otherwise, the first time a book is linked,
 * Notion's value wins; on a re-run only empty fields are filled. Notes and highlights carry source ids and are looked up including deleted ones, so a
 * re-run adds nothing twice and never brings a deleted one back.
 */
export async function importNotionBooks(db: Db, snap: NotionSnapshot, fetchFn: typeof fetch = fetch): Promise<NotionReport> {
  const report: NotionReport = { added: [], merged: [], notes: 0, highlights: 0, coversFromOpenLibrary: 0, coversFromNotion: 0, unknownToOpenLibrary: [] }
  const all = await db.select().from(book)
  const byPage = new Map(all.filter(b => b.notionPageId).map(b => [b.notionPageId!, b]))
  const byKey = new Map(all.map(b => [matchKey(b.title, b.authors[0]), b]))

  for (const n of snap.books) {
    const title = cleanName(n.name)
    const author = n.author ? cleanAuthor(n.author) : ''
    const startedOn = localDate(new Date(n.createdTime))
    const values = {
      title, authors: author ? [author] : [], pages: n.totalPages || null, genres: n.genres, description: n.description?.trim() || null,
      rating: starRating(n.rating), status: statusOf(n.status), progressPage: n.currentPage || null,
      startedOn, finishedOn: n.completed ? n.completed.slice(0, 10) : null,
    }
    let row: BookRow | undefined = byPage.get(n.pageId)
    let firstLink = false
    if (!row) {
      row = byKey.get(matchKey(title, author || undefined))
      if (row && row.notionPageId && row.notionPageId !== n.pageId) row = undefined
      firstLink = true
    }
    let id: number
    if (row) {
      const edited = row.edited ?? {}
      const patch: Record<string, unknown> = { notionPageId: n.pageId }
      for (const [k, v] of Object.entries(values)) {
        if (edited[k] || empty(v)) continue
        // Notion wins only when the book is first linked; after that the dashboard is the tracker (the reading timer's
        // progress, a status changed here), so a re-run fills only what is still empty.
        if (!firstLink && !empty((row as Record<string, unknown>)[k])) continue
        // Kavita's page count is the real one.
        if (k === 'pages' && row.source === 'kavita') continue
        if (JSON.stringify((row as Record<string, unknown>)[k]) !== JSON.stringify(v)) patch[k] = v
      }
      if (Object.keys(patch).length > 1 || row.notionPageId !== n.pageId) await db.update(book).set({ ...patch, updatedAt: new Date() }).where(eq(book.id, row.id))
      if (firstLink) report.merged.push(title)
      id = row.id
    } else {
      id = (await createPhysicalBook(db, { ...values, notionPageId: n.pageId })).id
      report.added.push(title)
    }

    await importNotesAndHighlights(db, id, n, snap, startedOn, report)

    if (firstLink) await fillCover(db, id, title, n.cover, fetchFn, report)
  }
  return report
}

async function importNotesAndHighlights(db: Db, bookId: number, n: NotionSnapshot['books'][number], snap: NotionSnapshot, startedOn: string, report: NotionReport) {
  const noon = fromLocal(`${startedOn}T12:00:00`)
  const [hls, notes] = await Promise.all([
    db.select().from(bookHighlight).where(eq(bookHighlight.bookId, bookId)),
    db.select().from(bookNote).where(eq(bookNote.bookId, bookId)),
  ])
  // Everything already on the book, deleted rows included.
  const sources = new Set([...hls, ...notes].map(r => r.sourceId).filter(Boolean))
  const folded = new Set(hls.map(h => foldQuote(h.quote)))
  const quotes = snap.quotes.filter(q => q.bookPageId === n.pageId && q.text.trim())
  const quoteTime = new Map(quotes.map(q => [foldQuote(q.text), new Date(q.createdTime)]))

  for (const b of n.notes) {
    if (!b.text.trim()) continue
    const sourceId = `notion:${b.id}`
    const p = parseNoteBullet(b.text)
    if (p.kind === 'highlight') {
      const f = foldQuote(p.quote)
      if (sources.has(sourceId) || folded.has(f)) continue
      await addHighlight(db, bookId, { quote: p.quote, page: p.page, note: p.note }, { sourceId, createdAt: quoteTime.get(f) ?? noon })
      folded.add(f)
      report.highlights++
    } else {
      if (sources.has(sourceId)) continue
      await addNote(db, bookId, p.text, { sourceId, createdAt: noon })
      report.notes++
    }
    sources.add(sourceId)
  }
  for (const q of quotes) {
    const sourceId = `notion-quote:${q.id}`
    const f = foldQuote(q.text)
    if (sources.has(sourceId) || folded.has(f)) continue
    await addHighlight(db, bookId, { quote: q.text.trim() }, { sourceId, createdAt: new Date(q.createdTime) })
    folded.add(f)
    sources.add(sourceId)
    report.highlights++
  }
  const summary = n.summary?.trim()
  const summaryId = `notion-summary:${n.pageId}`
  if (summary && !sources.has(summaryId)) {
    await addNote(db, bookId, summary, { sourceId: summaryId, createdAt: noon })
    report.notes++
  }
}

/** Open Library first (only empty fields); a Notion page image only when Open Library has no cover. */
async function fillCover(db: Db, id: number, title: string, cover: string | null, fetchFn: typeof fetch, report: NotionReport) {
  let b = (await getBook(db, id))!
  if (!b.coverRef && !b.openLibraryKey) {
    const r = await fillFromOpenLibrary(db, id, fetchFn).catch(() => null)
    if (r && !r.matched) report.unknownToOpenLibrary.push(title)
    if (r?.filled.includes('cover')) report.coversFromOpenLibrary++
    if (r) b = r.book
  }
  if (!b.coverRef && cover) {
    await db.update(book).set({ coverRef: `file:${cover}` }).where(and(eq(book.id, id)))
    report.coversFromNotion++
  }
}
