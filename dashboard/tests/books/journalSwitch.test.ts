import type { Db } from '../../server/db/client'
import { journalLink } from '../../server/db/schema'
import { addHighlight, addNote, createPhysicalBook, getBook, listHighlights, listNotes } from '../../server/books/store'
import { createTestDb } from '../helpers/db'
import { callRoute, statusOf } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))
// The routes start a push to Chirp; these tests are about the switches only.
vi.mock('../../server/sources/chirp/push', () => ({ pushJournalSoon: () => {} }))

const R = '../../server/api/books'

beforeEach(async () => {
  db = await createTestDb()
})

describe('journal switches', () => {
  it('a book starts with journalAuto off; notes and highlights follow it', async () => {
    const b = await createPhysicalBook(db, { title: 'The Example Book' })
    const n = await addNote(db, b.id, 'A thought')
    const h = await addHighlight(db, b.id, { quote: 'A line' })
    expect(b.journalAuto).toBe(false)
    expect(n).toMatchObject({ journal: null, journalState: 'off' })
    expect(h).toMatchObject({ journal: null, journalState: 'off' })
  })

  it('PATCH book { journalAuto } persists, and items then read as waiting to be sent', async () => {
    const b = await createPhysicalBook(db, { title: 'The Example Book' })
    await addNote(db, b.id, 'A thought')
    const out = await callRoute<{ journalAuto: boolean; edited: Record<string, true> }>(`${R}/[id].patch.ts`, { params: { id: String(b.id) }, body: { journalAuto: true } })
    expect(out.journalAuto).toBe(true)
    // Not a metadata edit: the Kavita sync doesn't need to keep its hands off anything.
    expect(out.edited).toEqual({})
    expect((await getBook(db, b.id))!.journalAuto).toBe(true)
    expect((await listNotes(db, b.id))[0]).toMatchObject({ journal: null, journalState: 'pending' })
  })

  it('PATCH note { journal } persists true, false and null', async () => {
    const b = await createPhysicalBook(db, { title: 'The Example Book' })
    const n = await addNote(db, b.id, 'A thought')
    const patch = (journal: unknown) => callRoute<{ journal: boolean | null }>(`${R}/[id]/notes/[nid].patch.ts`, { params: { id: String(b.id), nid: String(n.id) }, body: { journal } })
    expect((await patch(true)).journal).toBe(true)
    expect((await listNotes(db, b.id))[0]).toMatchObject({ journal: true, journalState: 'pending' })
    expect((await patch(false)).journal).toBe(false)
    expect((await listNotes(db, b.id))[0]).toMatchObject({ journal: false, journalState: 'off' })
    expect((await patch(null)).journal).toBeNull()
  })

  it('PATCH highlight { journal } persists; its other fields stay', async () => {
    const b = await createPhysicalBook(db, { title: 'The Example Book' })
    const h = await addHighlight(db, b.id, { quote: 'A line', note: 'mine' })
    const out = await callRoute<{ journal: boolean | null; note: string }>(`${R}/[id]/highlights/[hid].patch.ts`, { params: { id: String(b.id), hid: String(h.id) }, body: { journal: true } })
    expect(out).toMatchObject({ journal: true, note: 'mine' })
  })

  it('refuses a journal value that is not true, false or null (h3 answers 400 for a body that fails validation)', async () => {
    const b = await createPhysicalBook(db, { title: 'The Example Book' })
    const n = await addNote(db, b.id, 'A thought')
    const h = await addHighlight(db, b.id, { quote: 'A line' })
    // In the route harness a failed body parse throws the validation error itself (no status), so not-200 is the check.
    expect(await statusOf(callRoute(`${R}/[id]/notes/[nid].patch.ts`, { params: { id: String(b.id), nid: String(n.id) }, body: { journal: 'yes' } }))).not.toBe(200)
    expect(await statusOf(callRoute(`${R}/[id]/highlights/[hid].patch.ts`, { params: { id: String(b.id), hid: String(h.id) }, body: { journal: 'yes' } }))).not.toBe(200)
    expect(await statusOf(callRoute(`${R}/[id].patch.ts`, { params: { id: String(b.id) }, body: { journalAuto: 'yes' } }))).not.toBe(200)
    expect(await statusOf(callRoute(`${R}/[id]/notes/[nid].patch.ts`, { params: { id: String(b.id), nid: String(n.id) }, body: { journal: true, text: 'x' } }))).not.toBe(200)
    expect((await listNotes(db, b.id))[0]!.journal).toBeNull()
  })

  it('a note of another book is a 404', async () => {
    const a = await createPhysicalBook(db, { title: 'A' })
    const b = await createPhysicalBook(db, { title: 'B' })
    const n = await addNote(db, a.id, 'A thought')
    expect(await statusOf(callRoute(`${R}/[id]/notes/[nid].patch.ts`, { params: { id: String(b.id), nid: String(n.id) }, body: { journal: true } }))).toBe(404)
  })

  it('journalState follows the link: sent, edited in Chirp, or waiting with its error', async () => {
    const b = await createPhysicalBook(db, { title: 'The Example Book' })
    const [n1, n2, n3] = [await addNote(db, b.id, 'one'), await addNote(db, b.id, 'two'), await addNote(db, b.id, 'three')]
    await callRoute(`${R}/[id].patch.ts`, { params: { id: String(b.id) }, body: { journalAuto: true } })
    await db.insert(journalLink).values([
      { itemKind: 'note', itemId: n1!.id, entryId: '1', state: 'sent' },
      { itemKind: 'note', itemId: n2!.id, entryId: '2', state: 'edited-in-chirp' },
      { itemKind: 'note', itemId: n3!.id, entryId: '3', state: 'pending', error: 'Chirp: HTTP 503' },
    ])
    const byText = Object.fromEntries((await listNotes(db, b.id)).map(n => [n.text, n]))
    expect(byText.one).toMatchObject({ journalState: 'sent' })
    expect(byText.two).toMatchObject({ journalState: 'edited-in-chirp' })
    expect(byText.three).toMatchObject({ journalState: 'pending', journalError: 'Chirp: HTTP 503' })
    // Edited in Chirp stays so even when switched off: the dashboard won't touch that entry again.
    await callRoute(`${R}/[id].patch.ts`, { params: { id: String(b.id) }, body: { journalAuto: false } })
    expect((await listNotes(db, b.id)).find(n => n.text === 'two')).toMatchObject({ journalState: 'edited-in-chirp' })
    expect((await listHighlights(db, b.id))).toEqual([])
  })
})
