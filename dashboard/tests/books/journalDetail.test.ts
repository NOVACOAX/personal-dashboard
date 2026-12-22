import type { Db } from '../../server/db/client'
import { addHighlight, addNote, createPhysicalBook, updateBook } from '../../server/books/store'
import { setSourceConfig } from '../../server/lib/sourceConfig'
import { createTestDb } from '../helpers/db'
import { callRoute } from '../helpers/route'
import type { BookDetail } from '../../shared/types/reading'
import type { BookNote } from '../../shared/types/books'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))

beforeEach(async () => {
  db = await createTestDb()
})

describe('book page journal fields', () => {
  it('GET /api/books/:id has journalAuto, each highlight its journal and state, and whether Chirp is connected', async () => {
    const b = await createPhysicalBook(db, { title: 'The Example Book' })
    await addHighlight(db, b.id, { quote: 'A line' })
    await updateBook(db, b.id, { journalAuto: true })
    let d = await callRoute<BookDetail>('../../server/api/books/[id].get.ts', { params: { id: String(b.id) } })
    expect(d.book.journalAuto).toBe(true)
    expect(d.highlights[0]).toMatchObject({ journal: null, journalState: 'pending' })
    expect(d.journalConnected).toBe(false)
    await setSourceConfig(db, 'chirp', { baseUrl: 'http://chirp.test', apiKey: 'cjk_a.b.c' })
    d = await callRoute<BookDetail>('../../server/api/books/[id].get.ts', { params: { id: String(b.id) } })
    expect(d.journalConnected).toBe(true)
  })

  it('GET /api/books/:id/notes has each note\u2019s journal and state', async () => {
    const b = await createPhysicalBook(db, { title: 'The Example Book' })
    await addNote(db, b.id, 'A thought')
    const notes = await callRoute<BookNote[]>('../../server/api/books/[id]/notes.get.ts', { params: { id: String(b.id) } })
    expect(notes[0]).toMatchObject({ journal: null, journalState: 'off' })
  })
})
