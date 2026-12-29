import { eq } from 'drizzle-orm'
import { createTestDb } from '../../helpers/db'
import { CHIRP_CFG, chirpCipher, fakeChirp } from '../../helpers/chirp'
import { journalLink } from '../../../server/db/schema'
import { addHighlight, addNote, createPhysicalBook, deleteBook, deleteNote, setNoteJournal, updateBook, updateHighlight } from '../../../server/books/store'
import { runJob } from '../../../server/jobs/runner'
import { setSourceConfig } from '../../../server/lib/sourceConfig'
import { md5Hex } from '../../../server/sources/chirp/crypto'
import { makeChirpPush } from '../../../server/sources/chirp/push'
import { plainText } from '../../../server/sources/chirp/entry'
import { explainError } from '../../../app/utils/diagnose'

const COVER = Buffer.from('fake cover bytes')
let clock = new Date('2026-12-22T17:00:00Z')
const now = () => clock
const tick = (min = 1) => { clock = new Date(clock.getTime() + min * 60_000) }

async function setUp(opts: { cover?: Buffer | null } = {}) {
  clock = new Date('2026-12-22T17:00:00Z')
  const db = await createTestDb()
  await setSourceConfig(db, 'chirp', CHIRP_CFG)
  const chirp = fakeChirp()
  const covers: string[] = []
  const job = makeChirpPush({ cover: async (ref) => { covers.push(ref); return opts.cover === undefined ? COVER : opts.cover } })
  const run = () => runJob(db, job, { fetch: chirp.fetch, now })
  const book = await createPhysicalBook(db, { title: 'The Example Book', coverRef: 'openlibrary:123' })
  const links = () => db.select().from(journalLink)
  const puts = () => chirp.log.filter(l => l.method === 'PUT' && l.path.startsWith('/v1/records/'))
  return { db, chirp, run, book, links, puts, covers }
}

describe('chirp-push', () => {
  it('skips when Chirp is not connected', async () => {
    const db = await createTestDb()
    const r = await runJob(db, makeChirpPush(), { fetch: fakeChirp().fetch, now })
    expect(r.stats).toMatchObject({ skipped: 'not-configured' })
  })

  it('a book switched on sends each note and highlight, with labels, title, its own time and one shared cover', async () => {
    const { db, chirp, run, book, links } = await setUp()
    const n = await addNote(db, book.id, 'A thought', { createdAt: new Date('2026-12-20T08:00:00Z') })
    const h = await addHighlight(db, book.id, { quote: 'A line', page: 42, chapter: 'Chapter 3' }, { createdAt: new Date('2026-12-21T09:00:00Z') })
    await updateBook(db, book.id, { journalAuto: true })
    const r = await run()
    expect(r.stats).toMatchObject({ created: 2, updated: 0, removed: 0, refused: 0, failed: 0 })

    const rows = await links()
    expect(rows.map(l => l.state)).toEqual(['sent', 'sent'])
    const md5 = md5Hex(COVER)
    for (const l of rows) {
      const p = chirp.entryPayload(l.entryId)!
      expect(p.entry.labels).toEqual(['book', 'The Example Book'])
      expect(plainText(p.entry.json as string).split('\n')[0]).toBe('The Example Book')
      expect(Object.values(p.media)).toEqual([md5])
      expect(p.entry.images).toEqual(Object.keys(p.media))
    }
    const note = rows.find(l => l.itemKind === 'note' && l.itemId === n.id)!
    expect(chirp.entryPayload(note.entryId)!.entry.timestamp).toBe('2026-12-20T11:00:00.000')
    expect(rows.find(l => l.itemKind === 'highlight' && l.itemId === h.id)).toBeTruthy()

    // One cover upload, sealed under the media key, its md5 sealed in x-chirp-meta.
    expect(chirp.media.size).toBe(1)
    const [[mediaId, file]] = [...chirp.media.entries()]
    expect(mediaId).toBe(chirpCipher.mediaId(md5))
    expect(chirpCipher.openText(file!.meta)).toBe(md5)
    // The cover went up before any record (phones must never see an entry before its media).
    const firstMedia = chirp.log.findIndex(l => l.method === 'PUT' && l.path.startsWith('/v1/media/'))
    const firstRecord = chirp.log.findIndex(l => l.method === 'PUT' && l.path.startsWith('/v1/records/'))
    expect(firstMedia).toBeGreaterThanOrEqual(0)
    expect(firstMedia).toBeLessThan(firstRecord)
  })

  it('a second run with nothing changed sends nothing', async () => {
    const { db, run, book, puts } = await setUp()
    await addNote(db, book.id, 'A thought')
    await updateBook(db, book.id, { journalAuto: true })
    await run()
    const before = puts().length
    tick()
    const r = await run()
    expect(r.stats).toMatchObject({ created: 0, updated: 0, removed: 0 })
    expect(puts().length).toBe(before)
  })

  it('editing a highlight puts the same record again with a later updatedAt', async () => {
    const { db, chirp, run, book, links } = await setUp()
    const h = await addHighlight(db, book.id, { quote: 'A line', note: 'first' })
    await updateBook(db, book.id, { journalAuto: true })
    await run()
    const [link] = await links()
    const id = chirpCipher.recordId(link!.entryId)
    const first = chirp.records.get(id)!.updatedAt
    tick()
    await updateHighlight(db, book.id, h.id, { note: 'second' })
    const r = await run()
    expect(r.stats).toMatchObject({ updated: 1 })
    expect(chirp.records.get(id)!.updatedAt).toBeGreaterThan(first)
    expect(plainText(chirp.entryPayload(link!.entryId)!.entry.json as string)).toContain('second')
    expect((await links())[0]!.entryId).toBe(link!.entryId)
  })

  it('an item switched off on an auto book is tombstoned, and comes back with the same id when switched on', async () => {
    const { db, chirp, run, book, links } = await setUp()
    const n = await addNote(db, book.id, 'A thought')
    await updateBook(db, book.id, { journalAuto: true })
    await run()
    const [link] = await links()
    tick()
    await setNoteJournal(db, book.id, n.id, false)
    const r = await run()
    expect(r.stats).toMatchObject({ removed: 1 })
    expect(chirp.entryPayload(link!.entryId)!.entry).toMatchObject({ json: null, labels: [] })
    expect(chirp.entryPayload(link!.entryId)!.entry.deletedAt).toBeTruthy()
    expect((await links())[0]!.state).toBe('removed')
    tick()
    await setNoteJournal(db, book.id, n.id, null)
    await run()
    expect((await links())[0]).toMatchObject({ state: 'sent', entryId: link!.entryId })
    expect(chirp.entryPayload(link!.entryId)!.entry.deletedAt).toBeNull()
  })

  it('a deleted note, and a deleted book, are tombstoned; DELETE /v1/records is never used', async () => {
    const { db, chirp, run, book, links } = await setUp()
    const n = await addNote(db, book.id, 'one')
    await addNote(db, book.id, 'two')
    await updateBook(db, book.id, { journalAuto: true })
    await run()
    tick()
    await deleteNote(db, book.id, n.id)
    expect((await run()).stats).toMatchObject({ removed: 1 })
    tick()
    await deleteBook(db, book.id)
    expect((await run()).stats).toMatchObject({ removed: 1 })
    for (const l of await links()) {
      expect(l.state).toBe('removed')
      expect(chirp.entryPayload(l.entryId)!.entry.deletedAt).toBeTruthy()
    }
    expect(chirp.log.some(l => l.method === 'DELETE')).toBe(false)
  })

  it('an entry edited in Chirp is marked and never written again, not even to remove it', async () => {
    const { db, chirp, run, book, links, puts } = await setUp()
    const h = await addHighlight(db, book.id, { quote: 'A line', note: 'mine' })
    await updateBook(db, book.id, { journalAuto: true })
    await run()
    const [link] = await links()
    // The phone saves an edit later than the dashboard's put.
    tick()
    const p = chirp.entryPayload(link!.entryId)!
    chirp.putEntry({ ...p, entry: { ...p.entry, json: JSON.stringify([{ insert: 'Edited on the phone\n' }]) } } as never, clock.getTime())
    tick()
    await updateHighlight(db, book.id, h.id, { note: 'changed on the dashboard' })
    const before = puts().length
    const r = await run()
    expect(r.stats).toMatchObject({ refused: 1, updated: 0 })
    expect(puts().length).toBe(before)
    expect((await links())[0]!.state).toBe('edited-in-chirp')
    expect(plainText(chirp.entryPayload(link!.entryId)!.entry.json as string)).toBe('Edited on the phone\n')
    tick()
    await updateBook(db, book.id, { journalAuto: false })
    await run()
    expect(puts().length).toBe(before)
  })

  it('an edit on a phone that has not synced yet beats a later dashboard edit, and the entry is then left to Chirp', async () => {
    const { db, chirp, run, book, links } = await setUp()
    const h = await addHighlight(db, book.id, { quote: 'A line', note: 'mine' })
    await updateBook(db, book.id, { journalAuto: true })
    await run()
    const [link] = await links()
    const id = chirpCipher.recordId(link!.entryId)
    // The phone edits the entry while offline: it keeps its copy, stamped with the time of the edit.
    tick()
    const p = chirp.entryPayload(link!.entryId)!
    const phoneEdit = { ...p, entry: { ...p.entry, json: JSON.stringify([{ insert: 'Edited on the phone\n' }]) } }
    const phoneAt = clock.getTime()
    // Later the dashboard's copy changes and goes up first.
    tick(10)
    await updateHighlight(db, book.id, h.id, { note: 'changed on the dashboard' })
    expect((await run()).stats).toMatchObject({ updated: 1 })
    const dashboardAt = chirp.records.get(id)!.updatedAt
    // Older than the phone's edit, by Chirp's own rule (record and entry time): the phone keeps its copy on its next pull…
    expect(dashboardAt).toBeLessThan(phoneAt)
    expect(Date.parse(chirp.entryPayload(link!.entryId)!.entry.updatedAt as string)).toBe(dashboardAt)
    // …and the server takes the phone's when it syncs.
    expect(chirp.putEntry(phoneEdit as never, phoneAt)).toBe(true)
    tick()
    expect((await run()).stats).toMatchObject({ refused: 1, updated: 0 })
    expect((await links())[0]!.state).toBe('edited-in-chirp')
    expect(plainText(chirp.entryPayload(link!.entryId)!.entry.json as string)).toBe('Edited on the phone\n')
  })

  it('a tombstone also loses to a phone edit that has not synced yet', async () => {
    const { db, chirp, run, book, links } = await setUp()
    await addNote(db, book.id, 'A thought')
    await updateBook(db, book.id, { journalAuto: true })
    await run()
    const [link] = await links()
    tick()
    const phoneAt = clock.getTime()
    tick(10)
    await updateBook(db, book.id, { journalAuto: false })
    expect((await run()).stats).toMatchObject({ removed: 1 })
    expect(chirp.records.get(chirpCipher.recordId(link!.entryId))!.updatedAt).toBeLessThan(phoneAt)
  })

  it('stored:false (Chirp holds a newer copy) marks the link edited in Chirp', async () => {
    const { db, chirp, run, book, links } = await setUp()
    await addNote(db, book.id, 'A thought')
    await updateBook(db, book.id, { journalAuto: true })
    await run()
    const [link] = await links()
    // A copy far in the future lands between the list and the put (the list sees nothing yet).
    const id = chirpCipher.recordId(link!.entryId)
    tick()
    await db.update(journalLink).set({ signature: 'stale' }).where(eq(journalLink.id, link!.id))
    const realFetch = chirp.fetch
    const racing = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PUT' && String(input).includes('/v1/records/')) {
        const p = chirp.entryPayload(link!.entryId)!
        chirp.putEntry(p as never, clock.getTime() + 3_600_000)
      }
      return realFetch(input, init)
    }) as typeof fetch
    const r = await runJob(db, makeChirpPush({ cover: async () => COVER }), { fetch: racing, now })
    expect(r.stats).toMatchObject({ refused: 1 })
    expect((await links())[0]!.state).toBe('edited-in-chirp')
    expect(chirp.records.get(id)).toBeTruthy()
  })

  it('a cover upload that fails puts no record; the item waits with the error and goes on the next run', async () => {
    const { db, chirp, run, book, links } = await setUp()
    await addNote(db, book.id, 'A thought')
    await updateBook(db, book.id, { journalAuto: true })
    chirp.fail.status = 503
    chirp.fail.paths = /^\/v1\/media\//
    const r = await run()
    expect(r.stats).toMatchObject({ created: 0, failed: 1 })
    expect(chirp.log.some(l => l.method === 'PUT' && l.path.startsWith('/v1/records/'))).toBe(false)
    expect((await links())[0]).toMatchObject({ state: 'pending' })
    expect((await links())[0]!.error).toBeTruthy()
    chirp.fail.status = null
    tick()
    expect((await run()).stats).toMatchObject({ created: 1 })
    expect((await links())[0]).toMatchObject({ state: 'sent', error: null })
  })

  it('a put Chirp stored but whose answer was lost is not taken for an edit made in Chirp', async () => {
    const { db, chirp, run, book, links } = await setUp()
    const h = await addHighlight(db, book.id, { quote: 'A line', note: 'first' })
    await updateBook(db, book.id, { journalAuto: true })
    await run()
    tick()
    await updateHighlight(db, book.id, h.id, { note: 'second' })
    chirp.lose.nextPut = true
    expect((await run()).stats).toMatchObject({ failed: 1 })
    tick()
    let r = await run()
    expect(r.stats).toMatchObject({ refused: 0 })
    expect((await links())[0]).toMatchObject({ state: 'sent', error: null })
    // Switched off, its tombstone answer lost too: still the dashboard's own entry.
    tick()
    await updateBook(db, book.id, { journalAuto: false })
    chirp.lose.nextPut = true
    await run()
    tick()
    r = await run()
    expect(r.stats).toMatchObject({ refused: 0 })
    expect((await links())[0]).toMatchObject({ state: 'removed' })
    const [link] = await links()
    expect(chirp.entryPayload(link!.entryId)!.entry.deletedAt).toBeTruthy()
  })

  it('an entry moved into the vault in Chirp (403 locked) is left to Chirp, not retried', async () => {
    const { db, chirp, run, book, links } = await setUp()
    const h = await addHighlight(db, book.id, { quote: 'A line', note: 'first' })
    await updateBook(db, book.id, { journalAuto: true })
    await run()
    const [link] = await links()
    chirp.lock(link!.entryId)
    tick()
    await updateHighlight(db, book.id, h.id, { note: 'second' })
    const r = await run()
    expect(r.stats).toMatchObject({ refused: 1, failed: 0 })
    expect((await links())[0]).toMatchObject({ state: 'edited-in-chirp', error: null })
    const puts = chirp.log.filter(l => l.method === 'PUT' && l.path.startsWith('/v1/records/')).length
    tick()
    await run()
    expect(chirp.log.filter(l => l.method === 'PUT' && l.path.startsWith('/v1/records/')).length).toBe(puts)
  })

  it('a key deleted in Chirp fails the run as "key refused", leaving items waiting', async () => {
    const { db, chirp, run, book, links } = await setUp()
    await addNote(db, book.id, 'A thought')
    await updateBook(db, book.id, { journalAuto: true })
    chirp.fail.status = 401
    chirp.fail.paths = /^\/v1\/(records|media)\//
    const r = await run()
    expect(r.ok).toBe(false)
    expect(r.error).toMatch(/key refused/)
    // Settings reads it as a key that stopped working, with its Reconnect link.
    expect(explainError('Chirp Journal', '/settings#chirp', r.error!, 0, null).title).toBe(explainError('Chirp Journal', '/settings#chirp', 'HTTP 401: x', 0, null).title)
    expect((await links())[0]).toMatchObject({ state: 'pending' })
  })

  it('a book without a cover sends entries without images', async () => {
    const { db, chirp, run, book, links } = await setUp({ cover: null })
    await addNote(db, book.id, 'A thought')
    await updateBook(db, book.id, { journalAuto: true })
    await run()
    const p = chirp.entryPayload((await links())[0]!.entryId)!
    expect(p.entry.images).toEqual([])
    expect(p.media).toEqual({})
    expect(chirp.media.size).toBe(0)
  })

  it('nothing is sent while every switch is off', async () => {
    const { db, chirp, run, book } = await setUp()
    await addNote(db, book.id, 'A thought')
    await addHighlight(db, book.id, { quote: 'A line' })
    await run()
    expect(chirp.log.filter(l => l.method === 'PUT')).toEqual([])
  })
})
