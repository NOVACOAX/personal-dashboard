import { createTestDb } from '../../helpers/db'
import { listEvents } from '../../../server/events/store'
import { type Play, playToEvent, reconcilePlays, savePlays } from '../../../server/sources/spotify/plays'

const p = (origin: Play['origin'], endIso: string, uri = 'spotify:track:A'): Play =>
  ({ origin, uri, type: 'track', name: 'n', artists: [], album: null, endAt: new Date(endIso), msPlayed: 180000 })
const existing = (play: Play) => ({ ...play, externalId: playToEvent(play).externalId })

test('playToEvent maps a play to a spotify event', () => {
  const e = playToEvent(p('live', '2026-11-17T10:03:00Z'))
  expect(e).toMatchObject({ source: 'spotify', kind: 'play', externalId: 'live:spotify:track:A:2026-11-17T10:03:00.000Z',
    startAt: new Date('2026-11-17T10:00:00Z'), endAt: new Date('2026-11-17T10:03:00Z'), data: { origin: 'live', msPlayed: 180000 } })
})

test('history replaces matching live and recent', () => {
  const r = reconcilePlays([existing(p('live', '2026-11-17T10:00:40Z')), existing(p('recent', '2026-11-17T10:00:00Z'))], [p('history', '2026-11-17T10:00:05Z')])
  expect(r.save.map(x => x.origin)).toEqual(['history'])
  expect(r.removeExternalIds).toHaveLength(2)
})

test('live does not duplicate an existing recent play', () => {
  expect(reconcilePlays([existing(p('recent', '2026-11-17T10:00:00Z'))], [p('live', '2026-11-17T10:01:00Z')]).save).toEqual([])
})

test('same track played twice 4 minutes apart is two plays', () => {
  expect(reconcilePlays([], [p('recent', '2026-11-17T10:00:00Z'), p('recent', '2026-11-17T10:04:00Z')]).save).toHaveLength(2)
})

test('incoming duplicates collapse to the highest-ranked one', () => {
  const r = reconcilePlays([], [p('live', '2026-11-17T10:00:30Z'), p('history', '2026-11-17T10:00:00Z')])
  expect(r.save.map(x => x.origin)).toEqual(['history'])
})

test('different tracks at the same time are both kept', () => {
  expect(reconcilePlays([], [p('recent', '2026-11-17T10:00:00Z', 'spotify:track:A'), p('recent', '2026-11-17T10:00:00Z', 'spotify:track:B')]).save).toHaveLength(2)
})

test('savePlays end-to-end replaces live event with recent', async () => {
  const db = await createTestDb()
  expect(await savePlays(db, [p('live', '2026-11-17T10:01:00Z')])).toEqual({ saved: 1, replaced: 0 })
  expect(await savePlays(db, [p('recent', '2026-11-17T10:00:00Z')])).toEqual({ saved: 1, replaced: 1 })
  expect(await savePlays(db, [p('recent', '2026-11-17T10:00:00Z')])).toEqual({ saved: 0, replaced: 0 })
  const ev = await listEvents(db, { from: new Date('2026-11-17Z'), to: new Date('2026-11-18Z') })
  expect(ev).toHaveLength(1)
  expect(ev[0].data.origin).toBe('recent')
})

test('concurrent saves of the same play (live and recent jobs at once) store one event', async () => {
  const db = await createTestDb()
  await Promise.all([savePlays(db, [p('live', '2026-11-17T10:01:00Z')]), savePlays(db, [p('recent', '2026-11-17T10:00:00Z')])])
  const ev = await listEvents(db, { from: new Date('2026-11-17Z'), to: new Date('2026-11-18Z') })
  expect(ev.map(e => e.data.origin)).toEqual(['recent'])
})
