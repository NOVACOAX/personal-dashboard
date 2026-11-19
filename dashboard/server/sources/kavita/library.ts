import { defineJob } from '../../jobs/runner'
import { NOT_CONFIGURED, getSourceConfig } from '../../lib/sourceConfig'
import { upsertKavitaBook } from '../../books/store'
import { type KavitaConfig, kavitaClient } from './client'

/** Kavita summaries are HTML; the book page shows plain text. */
export function plainText(html: string | null | undefined): string | null {
  if (!html) return null
  const text = html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>\s*<p[^>]*>/gi, '\n\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .trim()
  return text || null
}

/** Nightly: every Kavita series into `book`, keeping whatever the user edited. */
export const kavitaLibrary = defineJob({
  name: 'kavita-library',
  cron: '15 3 * * *',
  async run({ db, fetch }) {
    const cfg = await getSourceConfig<KavitaConfig>(db, 'kavita')
    if (!cfg?.apiKey) return NOT_CONFIGURED
    const client = kavitaClient(cfg, fetch)
    const series = await client.allSeries()
    for (const s of series) {
      const meta = await client.seriesMetadata(s.id)
      await upsertKavitaBook(db, {
        seriesId: s.id,
        libraryId: s.libraryId ?? null,
        title: s.name,
        authors: (meta.writers ?? []).map(w => w.name).filter((n): n is string => Boolean(n)),
        year: meta.releaseYear && meta.releaseYear > 0 ? meta.releaseYear : null,
        pages: s.pages || null,
        genres: (meta.genres ?? []).map(g => g.title).filter((t): t is string => Boolean(t)),
        description: plainText(meta.summary),
        pagesRead: s.pagesRead ?? 0,
      })
    }
    return { books: series.length }
  },
})
