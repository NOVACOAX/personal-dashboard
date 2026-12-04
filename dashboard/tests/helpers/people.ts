import type { Db } from '../../server/db/client'
import { upsertEvents } from '../../server/events/store'
import { putSnapshot } from '../../server/snapshots/store'
import { storeContacts } from '../../server/sources/google/contactsJob'
import type { GContact } from '../../server/sources/google/contacts'

/** Made-up people only: the repo is public. */
let n = 0
export async function photo(db: Db, at: string, personIds: string[], place: { city?: string; country?: string } = {}) {
  const id = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
  await upsertEvents(db, [{
    source: 'immich', kind: 'photo', startAt: new Date(at), externalId: id,
    data: { assetId: id, personIds, city: place.city ?? null, country: place.country ?? null },
  }])
  return id
}

export async function meeting(db: Db, at: string, title: string, guests: string[]) {
  await upsertEvents(db, [{ source: 'calendar', kind: 'calendar', startAt: new Date(at), endAt: null, externalId: `cal1:${++n}`, data: { title, guests } }])
}

export async function immichSnap(db: Db, people: { id: string; name: string; isHidden?: boolean }[], takenOn = '2026-12-04') {
  await putSnapshot(db, { source: 'immich', kind: 'people', takenOn, data: people.map(p => ({ birthDate: null, isHidden: false, ...p })) })
}

export const gcontact = (id: string, name: string, over: Partial<GContact> = {}): GContact =>
  ({ resourceName: `people/${id}`, etag: `e-${id}`, names: [{ displayName: name }], ...over })

export async function contacts(db: Db, ...cs: GContact[]) {
  await storeContacts(db, cs)
}
