import { asc, eq, isNull } from 'drizzle-orm'
import type { Db } from '../db/client'
import { contact, person } from '../db/schema'
import type { GContact } from '../sources/google/contacts'
import { latestSnapshot } from '../snapshots/store'

export type Person = typeof person.$inferSelect
export type NewPerson = typeof person.$inferInsert
export type ContactRow = Omit<typeof contact.$inferSelect, 'data'> & { data: GContact }
export type ImmichPersonSnap = { id: string; name: string; birthDate: string | null; isHidden: boolean }

export async function getPerson(db: Db, id: number): Promise<Person | null> {
  const [row] = await db.select().from(person).where(eq(person.id, id))
  return row ?? null
}

/** Profiles on the People page: not removed. */
export async function listPeople(db: Db): Promise<Person[]> {
  return db.select().from(person).where(isNull(person.hiddenAt)).orderBy(asc(person.id))
}

export async function insertPerson(db: Db, p: NewPerson): Promise<Person> {
  const [row] = await db.insert(person).values(p).returning()
  return row
}

export async function updatePerson(db: Db, id: number, set: Partial<NewPerson>): Promise<void> {
  await db.update(person).set(set).where(eq(person.id, id))
}

export async function contactByResource(db: Db, resourceName: string): Promise<ContactRow | null> {
  const [row] = await db.select().from(contact).where(eq(contact.resourceName, resourceName))
  return (row as ContactRow | undefined) ?? null
}

export async function liveContacts(db: Db): Promise<ContactRow[]> {
  return await db.select().from(contact).where(isNull(contact.deletedAt)) as ContactRow[]
}

/** The newest Immich people snapshot (every person, hidden and unnamed included). */
export async function immichPeople(db: Db): Promise<ImmichPersonSnap[]> {
  return (await latestSnapshot<ImmichPersonSnap[]>(db, 'immich', 'people'))?.data ?? []
}

export const isNamed = (p: ImmichPersonSnap) => typeof p.name === 'string' && p.name.trim() !== ''

export async function personByContact(db: Db, resourceName: string): Promise<Person | null> {
  const [row] = await db.select().from(person).where(eq(person.contactResource, resourceName))
  return row ?? null
}

export async function personByImmich(db: Db, immichId: string): Promise<Person | null> {
  const [row] = await db.select().from(person).where(eq(person.immichPersonId, immichId))
  return row ?? null
}
