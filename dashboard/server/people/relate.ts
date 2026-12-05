import { and, eq, or } from 'drizzle-orm'
import type { Db } from '../db/client'
import { personRelation } from '../db/schema'
import { getSetting, setSetting } from '../settings/store'
import { type Deps, type ImmichOutcome, PeopleError, renameInImmich } from './edit'
import { mergeInto, reconcilePeople } from './reconcile'
import { getPerson, personByContact, updatePerson } from './store'
import { DISMISSED, listSuggestions } from './suggestions'

export const SUGGESTION_KEY = /^(link:\d{1,9}:people\/[A-Za-z0-9_-]{1,64}|rel:\d{1,9}:\d{1,9}:[a-z]{1,20})$/

/** A relation from `id`'s side: `myWord` is what `id` is to `otherId`. One per pair, either order. */
export async function addRelation(db: Db, id: number, input: { otherId: number; myWord: string; theirWord: string }): Promise<{ id: number }> {
  if (id === input.otherId) throw new PeopleError(400, 'A person has no relation to themselves')
  const [me, other] = [await getPerson(db, id), await getPerson(db, input.otherId)]
  if (!me || me.hiddenAt || !other || other.hiddenAt) throw new PeopleError(404, 'No such person')
  const existing = await db.select({ id: personRelation.id }).from(personRelation).where(or(
    and(eq(personRelation.aId, id), eq(personRelation.bId, input.otherId)),
    and(eq(personRelation.aId, input.otherId), eq(personRelation.bId, id)),
  ))
  if (existing.length) throw new PeopleError(409, 'They already have a relation')
  const [row] = await db.insert(personRelation).values({ aId: id, bId: input.otherId, aWord: input.myWord, bWord: input.theirWord })
    .returning({ id: personRelation.id })
  return row
}

export async function deleteRelation(db: Db, id: number, rid: number): Promise<void> {
  const gone = await db.delete(personRelation)
    .where(and(eq(personRelation.id, rid), or(eq(personRelation.aId, id), eq(personRelation.bId, id))))
    .returning({ id: personRelation.id })
  if (!gone.length) throw new PeopleError(404, 'No such relation')
}

/**
 * Confirm a suggestion. A link whose two names differ needs `keep` (spec §7: nothing renamed silently): `contact` →
 * the profile follows the contact and its name is written to Immich; `immich` → the profile keeps the Immich name as
 * its own and the contact isn't touched.
 */
export async function acceptSuggestion(
  db: Db, key: string, keep: 'contact' | 'immich' | undefined, deps: Deps,
): Promise<{ ok: true; personId?: number; immich?: ImmichOutcome }> {
  const s = (await listSuggestions(db)).find(x => x.key === key)
  if (!s) throw new PeopleError(404, 'That suggestion is gone')
  if (s.kind === 'relation') {
    await addRelation(db, s.aId, { otherId: s.bId, myWord: s.aWord, theirWord: s.bWord })
    return { ok: true }
  }
  if (s.names && !keep) throw new PeopleError(400, `Pick a name to keep: ${s.names.immich} (Immich) or ${s.names.contact} (Contacts)`)
  const face = (await getPerson(db, s.personId))!
  const owner = await personByContact(db, s.resourceName)
  let survivor: number
  if (owner) {
    await mergeInto(db, owner, face)
    survivor = owner.id
  } else {
    await updatePerson(db, face.id, { contactResource: s.resourceName })
    survivor = face.id
  }
  let immich: ImmichOutcome | undefined
  if ((await getPerson(db, survivor))!.nameEdited) {
    // A name edited here never changes by itself (spec §6.2): only the link is made.
  } else if (keep === 'immich' && s.names) {
    await updatePerson(db, survivor, { name: s.names.immich, nameEdited: true })
  } else {
    await updatePerson(db, survivor, { name: s.contactName, nameEdited: false })
    if (s.names) immich = await renameInImmich(db, face.immichPersonId!, s.contactName, deps)
  }
  await reconcilePeople(db)
  return { ok: true, personId: survivor, ...(immich ? { immich } : {}) }
}

/** Never show this suggestion again. */
export async function dismissSuggestion(db: Db, key: string): Promise<void> {
  const keys = await getSetting<string[]>(db, DISMISSED) ?? []
  if (!keys.includes(key)) await setSetting(db, DISMISSED, [...keys, key])
}
