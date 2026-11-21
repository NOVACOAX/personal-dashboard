import type { KavitaChapterDto, KavitaVolumeDto } from './client'

/** Kavita's `LibraryType.Book` (Kavita 0.9: Manga 0, Comic 1, Book 2), confirmed on the server 2026-11-21. */
export const BOOK_LIBRARY = 2

export type KavitaVolume = { volumeId: number; number: number; title: string; pages: number; pagesRead: number; chapterIds: number[] }

/**
 * A volume's number and title. Kavita names a volume "1: Welcome to Dead House" or only "1"; with no name
 * the chapter's title is used, then "<series> #<n>".
 */
export function volumeTitle(v: KavitaVolumeDto, chapter?: KavitaChapterDto, series = ''): { number: number; title: string } {
  const named = /^\s*(\d+(?:\.\d+)?)\s*[:\-–]\s*(.+)$/.exec(v.name ?? '')
  const number = named ? Number(named[1]) : v.number
  if (named) return { number, title: named[2]!.trim() }
  const t = chapter?.titleName?.trim()
  if (t) return { number, title: t }
  return { number, title: `${series || 'Volume'} #${number}` }
}

/** A series in a Book library with more than one volume holds separate books: one dashboard book each. */
export function splitPlan(libraryType: number | undefined, volumes: KavitaVolumeDto[]): 'split' | 'single' {
  return libraryType === BOOK_LIBRARY && volumes.length > 1 ? 'split' : 'single'
}

export function toVolume(v: KavitaVolumeDto, series: string): KavitaVolume {
  const { number, title } = volumeTitle(v, v.chapters?.[0], series)
  return { volumeId: v.id, number, title, pages: v.pages ?? 0, pagesRead: v.pagesRead ?? 0, chapterIds: (v.chapters ?? []).map(c => c.id) }
}
