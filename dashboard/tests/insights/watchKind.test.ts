import { sql } from 'drizzle-orm'
import { createTestDb } from '../helpers/db'
import { type NewEvent, upsertEvents } from '../../server/events/store'
import { queryRows } from '../../server/lib/sql'
import { watchKind, watchKindSql } from '../../server/insights/watchKind'

const jf = (itemType: string) => ({ source: 'jellyfin', kind: 'watch', data: { itemType } })
const FIXTURES = [
  jf('Movie'), jf('Video'), jf('Episode'), jf('TvChannel'), jf('Program'), jf('LiveTvProgram'), jf('Recording'), jf('LiveTvChannel'),
  jf('Audio'), jf('Trailer'), jf('Book'),
  { source: 'youtube', kind: 'watch', data: { videoId: 'a' } },
  { source: 'youtube', kind: 'watch', data: { videoId: 'b', music: true } },
  { source: 'youtube', kind: 'play', data: { videoId: 'c' } },
  { source: 'spotify', kind: 'play', data: {} },
]

test('watchKind on each item type', () => {
  expect(FIXTURES.map(watchKind)).toEqual([
    'film', 'film', 'series', 'tv', 'tv', 'tv', 'tv', 'tv',
    null, null, null,
    'youtube', null, null, null,
  ])
})

test('the SQL twin agrees with watchKind on every fixture row', async () => {
  const db = await createTestDb()
  const events: NewEvent[] = FIXTURES.map((f, i) => ({ ...f, startAt: new Date('2026-11-20T10:00:00Z'), externalId: `k${i}` }))
  await upsertEvents(db, events)
  const rows = await queryRows<{ external_id: string; k: string | null }>(db, sql`select e.external_id, ${watchKindSql} as k from event e order by e.id`)
  expect(rows.map(r => r.k)).toEqual(FIXTURES.map(watchKind))
})
