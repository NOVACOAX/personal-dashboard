import { z } from 'zod'
import { BOOK_STATUSES, HIGHLIGHT_COLORS } from '../../shared/types/books'

export const IdParam = z.object({ id: z.coerce.number().int().positive() })
export const HighlightParams = z.object({ id: z.coerce.number().int().positive(), hid: z.coerce.number().int().positive() })

const text = (max: number) => z.string().trim().min(1).max(max)
const page = z.number().int().min(0).max(100_000)

export const BookQuery = z.object({
  status: z.enum(BOOK_STATUSES as [string, ...string[]]).optional(),
  format: z.enum(['kavita', 'physical']).optional(),
  sort: z.enum(['recent', 'title', 'author', 'rating']).default('recent'),
})

export const NewBook = z.object({
  source: z.literal('physical'),
  title: text(300),
  authors: z.array(text(200)).max(20).optional(),
  year: z.number().int().min(0).max(3000).nullable().optional(),
  pages: z.number().int().min(1).max(100_000).nullable().optional(),
  openLibraryKey: z.string().regex(/^\/works\/OL\d+W$/).nullable().optional(),
  coverId: z.number().int().positive().nullable().optional(),
  status: z.enum(['want', 'not-started']).optional(),
})

export const BookPatchBody = z.union([
  z.object({ fillFromOpenLibrary: z.literal(true) }).strict(),
  z.object({
    title: text(300),
    authors: z.array(text(200)).max(20),
    year: z.number().int().min(0).max(3000).nullable(),
    pages: z.number().int().min(1).max(100_000).nullable(),
    genres: z.array(text(100)).max(30),
    description: z.string().trim().max(20_000).nullable(),
    status: z.enum(BOOK_STATUSES as [string, ...string[]]),
    rating: z.number().int().min(1).max(5).nullable(),
    progressPage: page.nullable(),
    journalAuto: z.boolean(),
  }).partial().strict(),
])

/** Hearth's outbox sends a client id with each note, so a retry stores it once. */
export const NoteBody = z.object({ text: text(10_000), clientId: z.string().trim().min(1).max(100).optional() })
export const HighlightBody = z.object({
  quote: text(10_000),
  page: page.nullable().optional(),
  chapter: z.string().trim().max(200).nullable().optional(),
  color: z.enum(HIGHLIGHT_COLORS as [string, ...string[]]).nullable().optional(),
  note: z.string().trim().max(10_000).nullable().optional(),
})
export const HighlightPatch = HighlightBody.partial().extend({ journal: z.boolean().nullable().optional() })
/** A note's switch to Chirp Journal: on, off, or null to follow the book. */
export const NotePatch = z.object({ journal: z.boolean().nullable() }).strict()

/** The phone sends its own time and a client id with every timer action (spec §7.2a); the web sends neither. */
const fromPhone = { clientId: z.string().trim().min(1).max(100).optional(), at: z.iso.datetime({ offset: true }).optional() }
/** The book the phone's pause, resume or stop was made for: refused if another book's timer runs now. */
const forBook = { bookId: z.number().int().positive().optional() }
export const TimerStart = z.object({ bookId: z.number().int().positive(), startPage: page.optional(), ...fromPhone })
/** No `endPage`: stop the clock and wait for the page. */
export const TimerStop = z.object({ endPage: page.optional(), ...fromPhone, ...forBook })
export const TimerResume = z.object({ endPage: page.optional(), ...fromPhone, ...forBook })
export const TimerPause = z.object({ ...fromPhone, ...forBook })
export const NoteParams = z.object({ id: z.coerce.number().int().positive(), nid: z.coerce.number().int().positive() })
