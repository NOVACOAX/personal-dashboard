import { createPostgresDb } from '../helpers/pg'
import { listEvents, upsertEvents } from '../../server/events/store'
import { savePlays } from '../../server/sources/spotify/plays'

const enabled = Boolean(process.env.TEST_DATABASE_URL)

describe.skipIf(!enabled)('on real Postgres (postgres-js)', () => {
  test('listEvents range filter works with Date parameters', async () => {
    const { db, drop } = await createPostgresDb()
    try {
      await upsertEvents(db, [{ source: 'wakatime', kind: 'coding', externalId: 'm',
        startAt: new Date('2026-11-17T23:50Z'), endAt: new Date('2026-11-18T00:10Z'), data: {} }])
      expect(await listEvents(db, { from: new Date('2026-11-18Z'), to: new Date('2026-11-19Z') })).toHaveLength(1)
      expect(await listEvents(db, { from: new Date('2026-11-19Z'), to: new Date('2026-11-20Z') })).toHaveLength(0)
      expect(await savePlays(db, [{ origin: 'live', uri: 'spotify:track:A', type: 'track', name: 'n', artists: [], album: null,
        endAt: new Date('2026-11-17T10:00Z'), msPlayed: 1000 }])).toEqual({ saved: 1, replaced: 0 })
    } finally {
      await drop()
    }
  })
})
