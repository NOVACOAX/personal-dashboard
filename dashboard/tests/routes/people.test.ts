import type { Db } from '../../server/db/client'
import { reconcilePeople } from '../../server/people/reconcile'
import { putSnapshot } from '../../server/snapshots/store'
import { storeContacts } from '../../server/sources/google/contactsJob'
import { createTestDb } from '../helpers/db'
import { callRoute } from '../helpers/route'

let db: Db
vi.mock('../../server/db/client', () => ({ getDb: () => db }))

test('/api/people names faces by their profile and gives personId', async () => {
  db = await createTestDb()
  await putSnapshot(db, {
    source: 'immich', kind: 'people', takenOn: '2026-12-04', data: [
      { id: 'i1', name: 'Amani Test', birthDate: null, isHidden: false },
      { id: 'i2', name: 'Zed Sample', birthDate: null, isHidden: false },
      { id: 'i3', name: '', birthDate: null, isHidden: false },
      { id: 'i4', name: 'Hidden One', birthDate: null, isHidden: true },
    ],
  })
  await storeContacts(db, [{ resourceName: 'people/c1', etag: 'e', names: [{ displayName: 'Amani Test' }] }])
  await reconcilePeople(db)
  // The contact's name changes: the profile follows it, and so does the face chip.
  await storeContacts(db, [{ resourceName: 'people/c1', etag: 'e2', names: [{ displayName: 'Amani Wanjiru' }] }])
  await reconcilePeople(db)
  const { person } = await import('../../server/db/schema')
  const { eq } = await import('drizzle-orm')
  const [zed] = await db.select().from(person).where(eq(person.immichPersonId, 'i2'))
  await db.update(person).set({ hiddenAt: new Date() }).where(eq(person.id, zed.id))

  const res = await callRoute<{ id: string; name: string; personId: number | null }[]>('../../server/api/people/index.get.ts', { params: {} })
  const [amani] = await db.select().from(person).where(eq(person.immichPersonId, 'i1'))
  expect(res).toEqual([
    { id: 'i1', name: 'Amani Wanjiru', personId: amani.id },
    { id: 'i2', name: 'Zed Sample', personId: null },
  ])
})
