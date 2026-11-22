import { readFile } from 'node:fs/promises'
import { z } from 'zod'

/** The Notion Book Tracker, as the build session wrote it from the Notion connector (no Notion key on the server). */
export const NotionSnapshotSchema = z.object({
  takenAt: z.string(),
  books: z.array(z.object({
    pageId: z.string().regex(/^[0-9a-f]{32}$/),
    name: z.string().min(1),
    author: z.string().nullable(),
    status: z.string().nullable(),
    rating: z.string().nullable(),
    totalPages: z.number().int().nonnegative().nullable(),
    currentPage: z.number().int().nonnegative().nullable(),
    completed: z.string().regex(/^\d{4}-\d{2}-\d{2}/).nullable(),
    createdTime: z.string(),
    genres: z.array(z.string()),
    description: z.string().nullable(),
    summary: z.string().nullable(),
    /** Each non-empty bullet of the page's "Notes" list: a stable id and its plain text. */
    notes: z.array(z.object({ id: z.string().min(1).max(200), text: z.string().min(1) })),
    /** A file name under `notion/covers/`, or null. */
    cover: z.string().regex(/^[A-Za-z0-9-]{1,64}$/).nullable(),
  })),
  quotes: z.array(z.object({
    id: z.string().regex(/^[0-9a-f]{32}$/),
    text: z.string(),
    bookPageId: z.string().nullable(),
    favourite: z.boolean(),
    createdTime: z.string(),
  })),
})
export type NotionSnapshot = z.infer<typeof NotionSnapshotSchema>

export const snapshotFile = (importDir: string) => `${importDir}/notion/book-tracker.json`
export const coversDir = (importDir: string) => `${importDir}/notion/covers`

/** The snapshot in `<importDir>/notion/`, or null when there is none. */
export async function readSnapshot(importDir: string): Promise<NotionSnapshot | null> {
  let raw: string
  try { raw = await readFile(snapshotFile(importDir), 'utf8') } catch { return null }
  return NotionSnapshotSchema.parse(JSON.parse(raw))
}
