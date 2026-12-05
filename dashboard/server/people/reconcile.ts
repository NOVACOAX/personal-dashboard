import { eq, inArray, or } from 'drizzle-orm'
import type { Db } from '../db/client'
import { contact, person, personRelation } from '../db/schema'
import { matchCandidates, type MatchContact } from './match'
import { type ContactRow, type Person, immichPeople, isNamed, liveContacts } from './store'

const nicknamesOf = (c: ContactRow) => (c.data.nicknames ?? []).map(n => n.value).filter(Boolean)
export const toMatch = (c: ContactRow): MatchContact => ({ resourceName: c.resourceName, displayName: c.displayName, nicknames: nicknamesOf(c) })

/**
 * Move `from`'s relations to `to`, dropping any that would point `to` at itself or repeat a pair `to` already has
 * (one relation per pair, either order).
 */
export async function moveRelations(db: Db, from: number, to: number): Promise<void> {
  const rels = await db.select().from(personRelation).where(or(inArray(personRelation.aId, [from, to]), inArray(personRelation.bId, [from, to])))
  const otherOf = (r: typeof rels[number], me: number) => r.aId === me ? r.bId : r.aId
  const taken = new Set(rels.filter(r => r.aId === to || r.bId === to).map(r => otherOf(r, to)))
  for (const r of rels.filter(r => r.aId === from || r.bId === from)) {
    const other = otherOf(r, from)
    if (other === to || taken.has(other)) {
      await db.delete(personRelation).where(eq(personRelation.id, r.id))
      continue
    }
    taken.add(other)
    await db.update(personRelation).set(r.aId === from ? { aId: to } : { bId: to }).where(eq(personRelation.id, r.id))
  }
}

/**
 * Fold profile `gone` (the Immich one) into `keep` (the contact's): `keep` takes its Immich person, fills what it
 * lacks from `gone`, and takes its relations; `gone` is deleted.
 */
export async function mergeInto(db: Db, keep: Person, gone: Person): Promise<void> {
  await db.transaction(async (tx) => {
    const t = tx as unknown as Db
    await moveRelations(t, gone.id, keep.id)
    await t.delete(person).where(eq(person.id, gone.id))
    await t.update(person).set({
      immichPersonId: keep.immichPersonId ?? gone.immichPersonId,
      relationToMe: keep.relationToMe ?? gone.relationToMe,
      photo: keep.photo ?? gone.photo,
      ageTyped: keep.ageTyped ?? gone.ageTyped,
      ageTypedAt: keep.ageTyped == null ? gone.ageTypedAt : keep.ageTypedAt,
      local: { ...gone.local, ...keep.local },
      ...(!keep.nameEdited && gone.nameEdited ? { name: gone.name, nameEdited: true } : {}),
    }).where(eq(person.id, keep.id))
  })
}

/**
 * Bring profiles in line with Immich and the contacts (spec §5–§7), in order:
 * 1. every named, not hidden Immich person gets a profile (unless one, removed or not, already holds it);
 * 2. a profile with an Immich person and no contact links to the contact of exactly the same name, when that match
 *    is unique both ways; a contact that already has its own profile merges with it under the same rule;
 * 3. names not edited here follow the contact, else the Immich name.
 */
export async function reconcilePeople(db: Db): Promise<{ created: number; linked: number; merged: number; renamed: number; removed: number; unlinked: number }> {
  const stats = { created: 0, linked: 0, merged: 0, renamed: 0, removed: 0, unlinked: 0 }
  const immich = await immichPeople(db)
  const immichById = new Map(immich.map(p => [p.id, p]))

  let all = await db.select().from(person)
  const held = new Set(all.map(p => p.immichPersonId).filter(Boolean))
  const fresh = immich.filter(p => isNamed(p) && !p.isHidden && !held.has(p.id))
  if (fresh.length) {
    await db.insert(person).values(fresh.map(p => ({ name: p.name.trim(), immichPersonId: p.id }))).onConflictDoNothing()
    stats.created = fresh.length
    all = await db.select().from(person)
  }

  // 1b. An Immich person no longer in Immich (merged or deleted there; the snapshot includes hidden people): a profile
  // with nothing of its own goes, one with a contact or anything set here stays without the Immich person.
  if (immich.length) {
    const related = new Set((await db.select({ a: personRelation.aId, b: personRelation.bId }).from(personRelation)).flatMap(r => [r.a, r.b]))
    for (const p of all.filter(x => x.immichPersonId && !immichById.has(x.immichPersonId))) {
      const ownPhoto = p.photo && !(p.photo.kind === 'immich-person' && p.photo.id === p.immichPersonId) ? p.photo : null
      const hasData = p.contactResource || p.nameEdited || p.relationToMe || p.ageTyped != null || ownPhoto
        || Object.keys(p.local ?? {}).length || related.has(p.id)
      if (hasData) {
        await db.update(person).set({ immichPersonId: null, photo: ownPhoto }).where(eq(person.id, p.id))
        stats.unlinked++
      } else {
        await db.delete(person).where(eq(person.id, p.id))
        stats.removed++
      }
    }
    if (stats.unlinked || stats.removed) all = await db.select().from(person)
  }

  // 2. Auto-link.
  const contacts = await liveContacts(db)
  const byContact = new Map(all.filter(p => p.contactResource).map(p => [p.contactResource!, p]))
  const unlinked = all.filter(p => p.immichPersonId && !p.contactResource && !p.hiddenAt)
  // Candidates: contacts with no profile, or whose profile has no Immich person and isn't removed.
  const candidates = contacts.filter((c) => {
    const owner = byContact.get(c.resourceName)
    return !owner || (!owner.immichPersonId && !owner.hiddenAt)
  }).map(toMatch)
  const nameFor = (p: Person) => immichById.get(p.immichPersonId!)?.name || p.name
  // A contact unlinked from a profile by hand is never linked to it again by itself.
  const exactOf = new Map(unlinked.map(p => [p.id, matchCandidates(nameFor(p), candidates).exact.filter(r => !(p.notContacts ?? []).includes(r))]))
  const claims = new Map<string, number>()
  for (const ids of exactOf.values()) for (const r of ids) claims.set(r, (claims.get(r) ?? 0) + 1)
  for (const p of unlinked) {
    const exact = exactOf.get(p.id)!
    if (exact.length !== 1 || claims.get(exact[0]) !== 1) continue
    const owner = byContact.get(exact[0])
    if (owner) {
      await mergeInto(db, owner, p)
      stats.merged++
    } else {
      await db.update(person).set({ contactResource: exact[0] }).where(eq(person.id, p.id))
      stats.linked++
    }
  }
  if (stats.linked || stats.merged) all = await db.select().from(person)

  // 3. Following names. A deleted contact keeps lending its last name.
  const contactName = new Map((await db.select({ r: contact.resourceName, n: contact.displayName }).from(contact)).map(c => [c.r, c.n.trim()]))
  for (const p of all) {
    if (p.nameEdited) continue
    const im = p.immichPersonId ? immichById.get(p.immichPersonId) : undefined
    const want = (p.contactResource && contactName.get(p.contactResource)) || (im && isNamed(im) ? im.name.trim() : '')
    if (want && want !== p.name) {
      await db.update(person).set({ name: want }).where(eq(person.id, p.id))
      stats.renamed++
    }
  }
  return stats
}
