import { defineJob } from '../../jobs/runner'
import { NOT_CONFIGURED, getSourceConfig } from '../../lib/sourceConfig'
import { type KavitaSeries, upsertKavitaBook, upsertKavitaVolumes } from '../../books/store'
import { type KavitaConfig, kavitaClient } from './client'
import { BOOK_LIBRARY, splitPlan, toVolume } from './volumes'

/** Kavita summaries are HTML; the book page shows plain text. */
export function plainText(html: string | null | undefined): string | null {
  if (!html) return null
  const text = html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>\s*<p[^>]*>/gi, '\n\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .trim()
  return text || null
}

/**
 * Nightly: every Kavita series into `book`, keeping whatever the user edited. A series in a Book library with more
 * than one volume (a box set like Goosebumps) becomes one book per volume, grouped in `book_series`.
 */
export const kavitaLibrary = defineJob({
  name: 'kavita-library',
  cron: '15 3 * * *',
  async run({ db, fetch }) {
    const cfg = await getSourceConfig<KavitaConfig>(db, 'kavita')
    if (!cfg?.apiKey) return NOT_CONFIGURED
    const client = kavitaClient(cfg, fetch)
    // Library types once per run. If Kavita won't say, the run fails (and the next one tries again): treating every
    // series as one book would put a second, combined book beside a split series' volumes.
    const types = new Map((await client.libraries()).map(l => [l.id, l.type]))
    const series = await client.allSeries()
    let books = 0
    let splitSeries = 0
    for (const s of series) {
      const meta = await client.seriesMetadata(s.id)
      const k: KavitaSeries = {
        seriesId: s.id,
        libraryId: s.libraryId ?? null,
        title: s.name,
        authors: (meta.writers ?? []).map(w => w.name).filter((n): n is string => Boolean(n)),
        year: meta.releaseYear && meta.releaseYear > 0 ? meta.releaseYear : null,
        pages: s.pages || null,
        genres: (meta.genres ?? []).map(g => g.title).filter((t): t is string => Boolean(t)),
        description: plainText(meta.summary),
        pagesRead: s.pagesRead ?? 0,
      }
      const type = types.get(s.libraryId)
      const volumes = type === BOOK_LIBRARY ? await client.volumes(s.id) : []
      if (Array.isArray(volumes) && splitPlan(type, volumes) === 'split') {
        const r = await upsertKavitaVolumes(db, k, volumes.map(v => toVolume(v, s.name)))
        books += r.bookIds.length
        splitSeries++
      } else {
        await upsertKavitaBook(db, k)
        books++
      }
    }
    return { books, series: series.length, splitSeries }
  },
})
