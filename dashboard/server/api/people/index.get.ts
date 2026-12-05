import { isNull } from 'drizzle-orm'
import { getDb } from '../../db/client'
import { person } from '../../db/schema'
import { immichPeople, isNamed } from '../../people/store'

/**
 * People Immich has named and not hidden, by name, for the face chips on Today and Timeline. A face with a profile
 * goes by the profile's name and carries its id, so the chip can open it.
 */
export default defineEventHandler(async () => {
  const db = getDb()
  const profiles = await db.select({ id: person.id, name: person.name, immichId: person.immichPersonId }).from(person).where(isNull(person.hiddenAt))
  const byImmich = new Map(profiles.filter(p => p.immichId).map(p => [p.immichId!, p]))
  return (await immichPeople(db))
    .filter(p => isNamed(p) && !p.isHidden)
    .map((p) => {
      const profile = byImmich.get(p.id)
      return { id: p.id, name: profile?.name ?? p.name, personId: profile?.id ?? null }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
})
