import { createTestDb } from '../../helpers/db'
import { journalLink } from '../../../server/db/schema'
import { upsertEvents } from '../../../server/events/store'
import { allocateEntryId, bookEntry, effectiveJournal, firstLine, parsePayload, plainText } from '../../../server/sources/chirp/entry'

const created = new Date('2026-12-22T16:30:00.123Z')
const cover = { name: 'book-cover-0123456789abcdef.jpg', md5: '0123456789abcdef0123456789abcdef' }
const highlight = { kind: 'highlight' as const, quote: 'All that is gold\ndoes not glitter', note: 'Loved this', page: 42, chapter: 'Chapter 3', createdAt: created }
const book = { title: 'The Example Book' }
const updatedAt = new Date('2026-12-22T17:00:00Z')

type Op = { insert: unknown; attributes?: Record<string, unknown> }
const ops = (payload: { entry: Record<string, unknown> }) => JSON.parse(payload.entry.json as string) as Op[]

describe('allocateEntryId', () => {
  it('gives items made in the same millisecond different ids (microseconds since the epoch)', async () => {
    const db = await createTestDb()
    const ids: string[] = []
    for (let i = 0; i < 3; i++) {
      const id = await allocateEntryId(db, created)
      ids.push(id)
      await db.insert(journalLink).values({ itemKind: 'note', itemId: i + 1, entryId: id, state: 'pending' })
    }
    expect(ids).toEqual(['1797957000123000', '1797957000123001', '1797957000123002'])
  })

  it('skips an id an entry in Chirp already has', async () => {
    const db = await createTestDb()
    await upsertEvents(db, [{ source: 'chirp', kind: 'entry', externalId: '1797957000123000', startAt: created, data: {} }])
    expect(await allocateEntryId(db, created)).toBe('1797957000123001')
  })
})

describe('bookEntry', () => {
  it('a highlight: the title line, the quote as a blockquote, the note, then page and chapter', () => {
    const { payload } = bookEntry({ entryId: '1797957000123000', book, item: highlight, cover, updatedAt })
    expect(payload.format).toBe(2)
    expect(payload.entry.labels).toEqual(['book', 'The Example Book'])
    expect(payload.entry.images).toEqual([cover.name])
    expect(payload.media).toEqual({ [cover.name]: cover.md5 })
    expect(firstLine(payload.entry.json as string)).toBe('The Example Book')
    expect(ops(payload)).toEqual([
      { insert: 'The Example Book\n' },
      { insert: 'All that is gold' }, { insert: '\n', attributes: { blockquote: true } },
      { insert: 'does not glitter' }, { insert: '\n', attributes: { blockquote: true } },
      { insert: 'Loved this\n' },
      { insert: 'p. 42 · Chapter 3\n' },
    ])
  })

  it('a note: the title line, then its text; no page line, no cover → no images', () => {
    const { payload } = bookEntry({ entryId: '1', book, item: { kind: 'note', text: 'A thought\nand more', createdAt: created }, cover: null, updatedAt })
    expect(plainText(payload.entry.json as string)).toBe('The Example Book\nA thought\nand more\n')
    expect(payload.entry.images).toEqual([])
    expect(payload.media).toEqual({})
  })

  it('a highlight with only a chapter, or nothing known, says what is known', () => {
    const only = (page: number | null, chapter: string | null) =>
      plainText(bookEntry({ entryId: '1', book, item: { ...highlight, note: null, page, chapter }, cover: null, updatedAt }).payload.entry.json as string)
    expect(only(null, 'Chapter 3')).toBe('The Example Book\nAll that is gold\ndoes not glitter\nChapter 3\n')
    expect(only(7, null)).toBe('The Example Book\nAll that is gold\ndoes not glitter\np. 7\n')
    expect(only(null, null)).toBe('The Example Book\nAll that is gold\ndoes not glitter\n')
  })

  it('dates: timestamp is the item\u2019s time as home wall-clock (how the app writes it); updatedAt in UTC', () => {
    const { payload } = bookEntry({ entryId: '1', book, item: highlight, cover, updatedAt })
    expect(payload.entry.timestamp).toBe('2026-12-22T19:30:00.123')
    expect(payload.entry.updatedAt).toBe('2026-12-22T17:00:00.000Z')
    expect(payload.entry.deletedAt).toBeNull()
  })

  it('the same content with a new updatedAt keeps the signature; other content changes it', () => {
    const a = bookEntry({ entryId: '1', book, item: highlight, cover, updatedAt })
    const b = bookEntry({ entryId: '1', book, item: highlight, cover, updatedAt: new Date('2027-01-01Z') })
    const c = bookEntry({ entryId: '1', book, item: { ...highlight, note: 'Changed' }, cover, updatedAt })
    const d = bookEntry({ entryId: '1', book, item: highlight, cover: null, updatedAt })
    expect(b.signature).toBe(a.signature)
    expect(c.signature).not.toBe(a.signature)
    expect(d.signature).not.toBe(a.signature)
  })

  it('has every key chirpEntryFromJson reads, in the types it expects, and reads back as an entry', () => {
    const { payload } = bookEntry({ entryId: '1797957000123000', book, item: highlight, cover, updatedAt })
    const e = payload.entry
    const types: Record<string, string> = {
      id: 'string', json: 'string', images: 'array', videos: 'array', audio: 'array', labels: 'array',
      latitude: 'null', longitude: 'null', address: 'null', timestamp: 'string', favorite: 'boolean',
      updatedAt: 'string', deletedAt: 'null', mood: 'null', pinned: 'boolean', backgroundId: 'null', promptId: 'null',
      privacyLevel: 'number', feelings: 'array', kind: 'null', people: 'array', sealed: 'null', updateDays: 'array',
    }
    for (const [k, t] of Object.entries(types)) {
      const v = e[k]
      expect(v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v, k).toBe(t)
    }
    expect(e.privacyLevel).toBe(0)
    expect(Object.keys(e)).not.toContain('lastBackup')
    expect(Object.keys(e)).not.toContain('localChanges')
    expect(parsePayload(payload)).toMatchObject({ id: '1797957000123000', labels: ['book', 'The Example Book'], deletedAt: null, vault: false })
  })

  it('a tombstone keeps the id and dates and drops the content, as the app\u2019s markDeleted does', () => {
    const deletedAt = new Date('2026-12-23T08:00:00Z')
    const { payload } = bookEntry({ entryId: '1', book, item: highlight, cover, updatedAt: deletedAt, deletedAt })
    expect(payload.entry).toMatchObject({ id: '1', json: null, images: [], labels: [], deletedAt: '2026-12-23T08:00:00.000Z', updatedAt: '2026-12-23T08:00:00.000Z' })
    expect(payload.media).toEqual({})
    expect(parsePayload(payload)?.deletedAt?.toISOString()).toBe('2026-12-23T08:00:00.000Z')
  })
})

describe('effectiveJournal', () => {
  it('the item\u2019s own value, else the book\u2019s', () => {
    const cases: [boolean | null, boolean, boolean][] = [
      [null, false, false], [null, true, true], [true, false, true], [true, true, true], [false, false, false], [false, true, false],
    ]
    for (const [journal, journalAuto, want] of cases) expect(effectiveJournal({ journal }, { journalAuto }), `${journal}/${journalAuto}`).toBe(want)
  })
})
