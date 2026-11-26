import type { NewEvent } from '../../events/store'
import type { ReadingHistoryItem } from './client'

/** Kavita's `*Utc` fields are UTC; if one arrives without a zone, don't let it be read as server-local time. */
const utc = (s: string) => new Date(/(Z|[+-]\d\d:?\d\d)$/.test(s) ? s : `${s}Z`)

function chapterIdsOf(chapters: unknown[]): number[] {
  return (chapters ?? []).map(c => (c as { chapterId?: unknown }).chapterId).filter((n): n is number => typeof n === 'number')
}

/** Kavita reading sessions → reading events (digital; physical books come from the phone widgets). */
export function historyToEvents(items: ReadingHistoryItem[]): NewEvent[] {
  return items.map(s => ({
    source: 'kavita',
    kind: 'reading',
    startAt: utc(s.startTimeUtc),
    endAt: utc(s.endTimeUtc),
    // Kavita lists a session once per series it read, so the series is part of the id.
    externalId: `session:${s.sessionId}:${s.seriesId}`,
    data: {
      seriesId: s.seriesId,
      seriesName: s.seriesName,
      format: s.seriesFormat,
      library: s.libraryName,
      chapters: s.chapters,
      // Which volume book a session belongs to (a split series): the chapters it read.
      chapterIds: chapterIdsOf(s.chapters),
      pagesRead: s.pagesRead,
      wordsRead: s.wordsRead,
      totalPages: s.totalPages,
      durationSec: s.durationSeconds,
      generated: s.isGeneratedSession,
      medium: 'digital',
    },
  }))
}
