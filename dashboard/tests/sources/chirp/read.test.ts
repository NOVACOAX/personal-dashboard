import { sql } from 'drizzle-orm'
import { createTestDb } from '../../helpers/db'
import { CHIRP_CFG, fakeChirp, phoneEntry } from '../../helpers/chirp'
import { journalLink } from '../../../server/db/schema'
import { listEvents } from '../../../server/events/store'
import { runJob } from '../../../server/jobs/runner'
import { setSourceConfig } from '../../../server/lib/sourceConfig'
import { getSetting } from '../../../server/settings/store'
import { firstLine, moodLabel, parseChirpTime, parsePayload } from '../../../server/sources/chirp/entry'
import { chirpEntries } from '../../../server/sources/chirp/read'

const ALL = { from: new Date('2000-01-01Z'), to: new Date('2100-01-01Z') }
const now = () => new Date('2026-12-22T20:00:00Z')

async function setUp(opts: Parameters<typeof fakeChirp>[0] = {}) {
  const db = await createTestDb()
  await setSourceConfig(db, 'chirp', CHIRP_CFG)
  const chirp = fakeChirp(opts)
  const run = () => runJob(db, chirpEntries, { fetch: chirp.fetch, now })
  const events = async () => (await listEvents(db, { ...ALL, sources: ['chirp'] }))
  return { db, chirp, run, events }
}

describe('chirp-entries', () => {
  it('skips when Chirp is not connected', async () => {
    const db = await createTestDb()
    const r = await runJob(db, chirpEntries, { fetch: fakeChirp().fetch, now })
    expect(r.stats).toMatchObject({ skipped: 'not-configured' })
  })

  it('mirrors an entry as one event with its first line and mood only', async () => {
    const { chirp, run, events } = await setUp()
    chirp.putEntry(phoneEntry('1766421000000000'), 1)
    const r = await run()
    expect(r.ok).toBe(true)
    const [e, ...rest] = await events()
    expect(rest).toHaveLength(0)
    expect(e).toMatchObject({
      source: 'chirp', kind: 'entry', externalId: '1766421000000000',
      startAt: new Date('2026-12-22T16:30:00Z'),
      data: { firstLine: 'Dinner with Ama', mood: 4, fromDashboard: false },
    })
  })

  it('keeps no decrypted text but the first line', async () => {
    const { db, chirp, run } = await setUp()
    chirp.putEntry(phoneEntry('1766421000000000', { labels: ['secret-label'], address: 'Secret Street', feelings: ['calm'] }), 1)
    await run()
    const dump = JSON.stringify((await db.execute(sql`select * from event`)).rows ?? []) + JSON.stringify((await db.execute(sql`select * from setting`)).rows ?? [])
    for (const word of ['rained', 'secret-label', 'Secret Street', 'calm']) expect(dump).not.toContain(word)
  })

  it('a second run with the cursor changes nothing; a later change is picked up', async () => {
    const { db, chirp, run, events } = await setUp()
    chirp.putEntry(phoneEntry('1766421000000000'), 1)
    await run()
    const cursor = await getSetting<string>(db, 'chirp.cursor')
    expect(cursor).toBeTruthy()
    const second = await run()
    expect(second.stats).toMatchObject({ saved: 0, removed: 0 })
    chirp.putEntry(phoneEntry('1766421000000000', { json: JSON.stringify([{ insert: 'Changed\n' }]) }), 2)
    await run()
    expect((await events())[0]!.data).toMatchObject({ firstLine: 'Changed' })
  })

  it('a tombstone removes the event', async () => {
    const { chirp, run, events } = await setUp()
    chirp.putEntry(phoneEntry('1766421000000000'), 1)
    await run()
    chirp.putEntry(phoneEntry('1766421000000000', { json: null, deletedAt: '2026-12-22T20:00:00.000Z' }), 2)
    const r = await run()
    expect(r.stats).toMatchObject({ removed: 1 })
    expect(await events()).toHaveLength(0)
  })

  it('an entry moved into the vault leaves the Timeline by the next daily full list', async () => {
    const db = await createTestDb()
    await setSourceConfig(db, 'chirp', CHIRP_CFG)
    const chirp = fakeChirp()
    let at = new Date('2026-12-22T20:00:00Z')
    const run = () => runJob(db, chirpEntries, { fetch: chirp.fetch, now: () => at })
    chirp.putEntry(phoneEntry('1766421000000000'), 1)
    chirp.putEntry(phoneEntry('1766421000000001'), 1)
    await run()
    chirp.lock('1766421000000000')
    at = new Date('2026-12-22T20:15:00Z')
    await run()
    at = new Date('2026-12-23T20:30:00Z')
    await run()
    expect((await listEvents(db, { ...ALL, sources: ['chirp'] })).map(e => e.externalId)).toEqual(['1766421000000001'])
  })

  it('skips let-go and badges records, clips, and vault entries', async () => {
    const { chirp, run, events } = await setUp()
    chirp.putOther('stats-letgo', { format: 2, kind: 'letgo', times: [1], updatedAt: '2026-12-22T10:00:00Z' }, 1)
    chirp.putOther('stats-badges', { format: 2, kind: 'badges', earned: {}, updatedAt: '2026-12-22T10:00:00Z' }, 1)
    chirp.putEntry(phoneEntry('1766421000000001', { kind: 'clip' }), 1)
    chirp.putEntry(phoneEntry('1766421000000002', { privacyLevel: 2, sealed: 'v:abc' }), 1)
    chirp.putEntry(phoneEntry('1766421000000003'), 1)
    await run()
    expect((await events()).map(e => e.externalId)).toEqual(['1766421000000003'])
  })

  it('ignores a record filed under an id that is not its entry\u2019s', async () => {
    const { chirp, run, events } = await setUp()
    chirp.putEntry(phoneEntry('1766421000000000'), 1)
    const [only] = [...chirp.records.values()]
    // Another entry's payload under this record's id, sealed for that id: a server mix-up or a forgery.
    const { chirpCipher } = await import('../../helpers/chirp')
    only!.data = chirpCipher.sealRecord(only!.id, Buffer.from(JSON.stringify(phoneEntry('999'))))
    await run()
    expect(await events()).toHaveLength(0)
  })

  it('marks an entry the dashboard made as fromDashboard', async () => {
    const { db, chirp, run, events } = await setUp()
    await db.insert(journalLink).values({ itemKind: 'note', itemId: 1, entryId: '1766421000000000', state: 'sent' })
    chirp.putEntry(phoneEntry('1766421000000000'), 1)
    await run()
    expect((await events())[0]!.data).toMatchObject({ fromDashboard: true })
  })

  it('410 cursor_expired clears the cursor and lists everything again', async () => {
    const { chirp, run, events } = await setUp()
    chirp.putEntry(phoneEntry('1766421000000000'), 1)
    await run()
    chirp.expireCursors()
    chirp.putEntry(phoneEntry('1766421000000001'), 1)
    const r = await run()
    expect(r.ok).toBe(true)
    expect((await events()).map(e => e.externalId).sort()).toEqual(['1766421000000000', '1766421000000001'])
    expect(chirp.log.filter(l => l.path === '/v1/records').length).toBe(2)
  })

  it('follows pages while more is true', async () => {
    const { chirp, run, events } = await setUp({ pageSize: 2 })
    for (let i = 0; i < 5; i++) chirp.putEntry(phoneEntry(`176642100000000${i}`), 1)
    await run()
    expect(await events()).toHaveLength(5)
  })
})

describe('entry parsing', () => {
  it('firstLine: the text before the first line break, embeds skipped, cut to 80 with …', () => {
    expect(firstLine(JSON.stringify([{ insert: 'Dinner with Ama\nIt rained' }]))).toBe('Dinner with Ama')
    expect(firstLine(JSON.stringify([{ insert: { image: 'x.jpg' } }, { insert: '  Hello' }, { insert: ' there\nmore' }]))).toBe('Hello there')
    expect(firstLine(JSON.stringify([{ insert: '\n\n  Late start\n' }]))).toBe('Late start')
    const long = 'a'.repeat(81)
    const cut = firstLine(JSON.stringify([{ insert: long }]))
    expect(cut).toHaveLength(80)
    expect(cut.endsWith('…')).toBe(true)
    expect(firstLine(JSON.stringify([{ insert: 'b'.repeat(80) }]))).toBe('b'.repeat(80))
    expect(firstLine(null)).toBe('')
    expect(firstLine('not json')).toBe('')
  })

  it('parseChirpTime: an offset or Z as given; none as Nairobi time (how the app writes it)', () => {
    expect(parseChirpTime('2026-12-22T23:30:00.000').toISOString()).toBe('2026-12-22T20:30:00.000Z')
    expect(parseChirpTime('2026-12-22T23:30:00.000Z').toISOString()).toBe('2026-12-22T23:30:00.000Z')
    expect(parseChirpTime('2026-12-22T23:30:00.000+01:00').toISOString()).toBe('2026-12-22T22:30:00.000Z')
    expect(parseChirpTime('2026-12-22T23:30:00.123456').toISOString()).toBe('2026-12-22T20:30:00.123Z')
  })

  it('parsePayload: an entry, or null for anything else', () => {
    expect(parsePayload(phoneEntry('1'))).toMatchObject({ id: '1', mood: 4, labels: [], deletedAt: null, kind: null })
    expect(parsePayload({ format: 2, kind: 'letgo', times: [] })).toBeNull()
    expect(parsePayload({ format: 2, entry: { json: 'x' } })).toBeNull()
    expect(parsePayload('nope')).toBeNull()
  })

  it('moodLabel: the app\u2019s words for 1–5', () => {
    expect([1, 2, 3, 4, 5, null, 7].map(moodLabel)).toEqual(['Awful', 'Bad', 'Okay', 'Good', 'Great', null, null])
  })
})

describe('journal lane', () => {
  it('an entry is a Journal pin: first line, mood, and a book mark for dashboard entries', async () => {
    const { buildDay } = await import('../../../server/insights/day')
    const { upsertEvents } = await import('../../../server/events/store')
    const db = await createTestDb()
    await upsertEvents(db, [
      { source: 'chirp', kind: 'entry', externalId: '1', startAt: new Date('2026-12-22T16:30:00Z'), data: { firstLine: 'Dinner with Ama', mood: 4, fromDashboard: false } },
      { source: 'chirp', kind: 'entry', externalId: '2', startAt: new Date('2026-12-22T17:00:00Z'), data: { firstLine: 'The Example Book', mood: null, fromDashboard: true } },
    ])
    const day = await buildDay(db, '2026-12-22', new Date('2026-12-23T12:00:00Z'))
    const lane = day.lanes.find(l => l.key === 'journal')!
    expect(lane.label).toBe('Journal')
    expect(lane.pins.map(({ refs: _, ...p }) => p)).toEqual([
      { at: '2026-12-22T16:30:00.000Z', label: 'Dinner with Ama', detail: 'Good' },
      { at: '2026-12-22T17:00:00.000Z', label: 'The Example Book', book: true },
    ])
    expect(day.feed.filter(f => f.lane === 'journal').map(f => f.sub)).toEqual(['Journal · Good', 'From a book'])
  })
})
