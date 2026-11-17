import { createTestDb } from '../helpers/db'
import { event } from '../../server/db/schema'

test('event (source, externalId) is unique', async () => {
  const db = await createTestDb()
  const row = { source: 'wakatime', kind: 'coding', startAt: new Date('2026-11-17T08:00Z'), externalId: 'x', data: {} }
  await db.insert(event).values(row)
  await expect(db.insert(event).values(row)).rejects.toThrow()
})
