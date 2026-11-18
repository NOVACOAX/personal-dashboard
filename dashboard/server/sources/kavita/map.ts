import type { NewEvent } from '../../events/store'
import type { ReadingHistoryItem } from './client'

/** Kavita's `*Utc` fields are UTC; if one arrives without a zone, don't let it be read as server-local time. */
const utc = (s: string) => new Date(/(Z|[+-]\d\d:?\d\d)$/.test(s) ? s : `${s}Z`)

/** Kavita reading sessions → reading events (digital; physical books come from the phone widgets). */
export function historyToEvents(items: ReadingHistoryItem[]): NewEvent[] {
  return items.map(s => ({
    source: 'kavita',
    kind: 'reading',
    startAt: utc(s.startTimeUtc),
    endAt: utc(s.endTimeUtc),
    externalId: `session:${s.sessionId}`,
    data: {
      seriesId: s.seriesId,
      seriesName: s.seriesName,
      format: s.seriesFormat,
      library: s.libraryName,
      chapters: s.chapters,
      pagesRead: s.pagesRead,
      wordsRead: s.wordsRead,
      totalPages: s.totalPages,
      durationSec: s.durationSeconds,
      generated: s.isGeneratedSession,
      medium: 'digital',
    },
  }))
}
