import type { NewEvent } from '../../events/store'
import type { ReadingHistoryItem } from './client'

/** Kavita reading sessions → reading events (digital; physical books come from the phone widgets). */
export function historyToEvents(items: ReadingHistoryItem[]): NewEvent[] {
  return items.map(s => ({
    source: 'kavita',
    kind: 'reading',
    startAt: new Date(s.startTimeUtc),
    endAt: new Date(s.endTimeUtc),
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
