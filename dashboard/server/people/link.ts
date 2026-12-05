import { eq, or } from 'drizzle-orm'
import type { Db } from '../db/client'
import { person, personRelation } from '../db/schema'
import { type ContactsOutcome, type Deps, type ImmichOutcome, PeopleError, renameInImmich, sendField } from './edit'
import { CONTACT_FIELDS, type ContactField, type FieldValues, type Override, type PhotoPick, fromContact, sameValue } from './fields'
import { facePath, profileFields } from './profile'
import { moveRelations, reconcilePeople } from './reconcile'
import { type ContactRow, type Person, contactByResource, getPerson, immichPeople, isNamed, personByContact } from './store'

// Linking a profile to a Google contact by hand, and unlinking (people redesign §4, §7.2–7.5). The dashboard keeps
// what the owner chooses; Google and Immich change only on their ticks.

export type LinkField = 'name' | 'photo' | ContactField
export type Keep = 'profile' | 'contact' | 'both'
export type LinkRow = { field: LinkField; profile: unknown; contact: unknown; canBoth: boolean }
export type LinkPreview = { rows: LinkRow[]; comes: LinkField[]; stays: LinkField[]; fillIns: string[]; immichName: string | null }
export type LinkInput = { contact: string; keep: Partial<Record<LinkField, Keep>>; writeToGoogle: boolean; renameInImmich: boolean }

const LISTS: ContactField[] = ['phone', 'email', 'address']
const empty = (v: unknown) => v == null || v === '' || (Array.isArray(v) && v.length === 0)
const ownPhotoPath = (c: ContactRow) => (c.data.photos ?? []).some(p => !p.default && p.url)
  ? `/api/images/google-contact/${c.resourceName.replace(/^people\//, '')}` : null

type Plan = {
  p: Person
  c: ContactRow
  holder: Person | null // the contact's own visible profile with no Immich face (folded in), if any
  hidden: Person | null // a removed profile still holding the contact (it gives the contact up)
  left: Record<ContactField, unknown>
  right: Record<ContactField, unknown>
  raw: FieldValues
  names: { left: string; right: string }
  photos: { left: string | null; right: string | null; rightPick: PhotoPick | null }
  preview: LinkPreview
}

async function livePerson(db: Db, id: number): Promise<Person> {
  const p = await getPerson(db, id)
  if (!p || p.hiddenAt) throw new PeopleError(404, 'No such person')
  return p
}

/** Everything a link needs, worked out once for the preview and the link itself. */
async function planLink(db: Db, id: number, resourceName: string): Promise<Plan> {
  const p = await livePerson(db, id)
  const mine = p.contactResource ? await contactByResource(db, p.contactResource) : null
  if (mine && !mine.deletedAt) throw new PeopleError(409, `${p.name} is already linked to a contact`)
  const c = await contactByResource(db, resourceName)
  if (!c || c.deletedAt) throw new PeopleError(404, 'No such contact')
  const owner = await personByContact(db, resourceName)
  let holder: Person | null = null
  let hidden: Person | null = null
  if (owner && owner.id !== p.id) {
    if (owner.hiddenAt) hidden = owner
    else if (owner.immichPersonId) throw new PeopleError(409, `That contact is on ${owner.name}'s profile`)
    else holder = owner
  }
  const raw = fromContact(c.data)
  const leftF = profileFields(p, null)
  const rightF = profileFields(holder ?? { local: {} }, c)
  const left = Object.fromEntries(CONTACT_FIELDS.map(f => [f, leftF[f].value])) as Record<ContactField, unknown>
  const right = Object.fromEntries(CONTACT_FIELDS.map(f => [f, rightF[f].value])) as Record<ContactField, unknown>
  const names = { left: p.name, right: holder?.name ?? c.displayName }
  const rightPick = holder?.photo ?? null
  const photos = {
    left: await facePath(db, p, null),
    right: holder?.photo ? await facePath(db, holder, null) : ownPhotoPath(c),
    rightPick,
  }

  const rows: LinkRow[] = []
  const comes: LinkField[] = []
  const stays: LinkField[] = []
  if (names.left.trim() !== names.right.trim()) rows.push({ field: 'name', profile: names.left, contact: names.right, canBoth: false })
  if (photos.left && photos.right) rows.push({ field: 'photo', profile: photos.left, contact: photos.right, canBoth: false })
  else if (!photos.left && photos.right) comes.push('photo')
  for (const f of CONTACT_FIELDS) {
    const l = left[f], r = right[f]
    if (!empty(l) && !empty(r) && !sameValue(l, r)) rows.push({ field: f, profile: l, contact: r, canBoth: LISTS.includes(f) })
    else if (empty(l) && !empty(r)) comes.push(f)
    else if (!empty(l) && empty(r)) stays.push(f)
  }
  const fillIns: string[] = []
  if (holder) {
    const rels = await db.select().from(personRelation).where(or(eq(personRelation.aId, holder.id), eq(personRelation.bId, holder.id)))
    if (rels.length) fillIns.push(`Their people (${rels.length})`)
    if (holder.relationToMe && !p.relationToMe) fillIns.push(`To you: ${holder.relationToMe}`)
    if (holder.ageTyped != null && p.ageTyped == null) fillIns.push(`Age: about ${holder.ageTyped}`)
  }
  const im = p.immichPersonId ? (await immichPeople(db)).find(x => x.id === p.immichPersonId) : undefined
  return { p, c, holder, hidden, left, right, raw, names, photos, preview: { rows, comes, stays, fillIns, immichName: im && isNamed(im) ? im.name.trim() : null } }
}

/** What linking `id` to the contact would ask (rows that clash) and bring (comes, stays, fill-ins). */
export async function linkPreview(db: Db, id: number, resourceName: string): Promise<LinkPreview> {
  return (await planLink(db, id, resourceName)).preview
}

/** Profile's entries first, then the contact's that aren't already there. */
function union(l: unknown, r: unknown): unknown {
  const a = (l ?? []) as unknown[], b = (r ?? []) as unknown[]
  return [...a, ...b.filter(x => !a.some(y => sameValue(x, y)))]
}

/** Link `id` to the contact, keeping per clashing field what `keep` says (missing: the contact's side). */
export async function linkContact(db: Db, id: number, input: LinkInput, deps: Deps): Promise<{ ok: true; fields: Partial<Record<LinkField, ContactsOutcome>>; immich?: ImmichOutcome }> {
  for (const [f, k] of Object.entries(input.keep)) {
    if (k === 'both' && !LISTS.includes(f as ContactField)) throw new PeopleError(400, `Only phones, emails and addresses can be kept both (${f})`)
  }
  const plan = await planLink(db, id, input.contact)
  const { p, c, holder, hidden, left, right, raw, names, photos, preview } = plan
  const choice = (f: LinkField): Keep => preview.rows.some(r => r.field === f) ? input.keep[f] ?? 'contact' : 'contact'
  const at = deps.now().toISOString()
  const pLocal = (p.local ?? {}) as Record<string, Override | undefined>
  const hLocal = (holder?.local ?? {}) as Record<string, Override | undefined>
  const local: Record<string, Override> = {}
  for (const [k, v] of Object.entries(pLocal)) if (v && !(CONTACT_FIELDS as readonly string[]).includes(k)) local[k] = v
  const toSend: { field: LinkField; value: unknown }[] = []
  for (const f of CONTACT_FIELDS) {
    if (preview.stays.includes(f)) {
      local[f] = { ...pLocal[f]!, base: raw[f] as never }
      continue
    }
    const k = choice(f)
    if (k === 'contact') {
      if (hLocal[f]) local[f] = hLocal[f]!
      continue
    }
    const value = k === 'both' ? union(left[f], right[f]) : left[f]
    local[f] = { value, editedAt: at, base: raw[f] as never, state: 'local' }
    toSend.push({ field: f, value })
  }

  let name = p.name
  let nameEdited = p.nameEdited
  if (preview.rows.some(r => r.field === 'name')) {
    if (choice('name') === 'contact') { name = names.right; nameEdited = holder?.nameEdited ?? false }
    else { nameEdited = true; toSend.push({ field: 'name', value: names.left }) }
  }
  let photo = p.photo ?? null
  if (preview.comes.includes('photo') || (preview.rows.some(r => r.field === 'photo') && choice('photo') === 'contact')) {
    photo = photos.rightPick ?? { kind: 'google-contact', id: c.resourceName.replace(/^people\//, '') }
  } else if (preview.rows.some(r => r.field === 'photo')) {
    const pick: PhotoPick | null = p.photo ?? (p.immichPersonId ? { kind: 'immich-person', id: p.immichPersonId } : null)
    if (pick) toSend.push({ field: 'photo', value: pick })
  }

  await db.transaction(async (tx) => {
    const t = tx as unknown as Db
    if (hidden) await t.update(person).set({ contactResource: null }).where(eq(person.id, hidden.id))
    if (holder) {
      await moveRelations(t, holder.id, p.id)
      await t.delete(person).where(eq(person.id, holder.id))
    }
    await t.update(person).set({
      contactResource: c.resourceName,
      notContacts: (p.notContacts ?? []).filter(r => r !== c.resourceName),
      local, name, nameEdited, photo,
      ...(holder && !p.relationToMe && holder.relationToMe ? { relationToMe: holder.relationToMe } : {}),
      ...(holder && p.ageTyped == null && holder.ageTyped != null ? { ageTyped: holder.ageTyped, ageTypedAt: holder.ageTypedAt } : {}),
    }).where(eq(person.id, p.id))
  })

  const fields: Partial<Record<LinkField, ContactsOutcome>> = {}
  if (input.writeToGoogle) {
    for (const s of toSend) {
      const fresh = (await getPerson(db, p.id))!
      const row = (await contactByResource(db, c.resourceName))!
      fields[s.field] = (await sendField(db, fresh, row, s.field, s.value, deps)).contacts
      // A conflict drops the field's override (an open form would ask again); there is no form here, so the kept
      // value goes back as Edited here, with the base it was chosen against: the profile then shows "Contacts says"
      // with Google's newer value.
      if (fields[s.field] === 'conflict' && local[s.field]) {
        const after = (await getPerson(db, p.id))!
        await db.update(person).set({ local: { ...(after.local ?? {}), [s.field]: local[s.field] } }).where(eq(person.id, p.id))
      }
    }
  }
  let immich: ImmichOutcome | undefined
  if (input.renameInImmich && p.immichPersonId && preview.immichName !== null && name.trim() !== preview.immichName) {
    immich = await renameInImmich(db, p.immichPersonId, name, deps)
  }
  await reconcilePeople(db)
  return { ok: true, fields, ...(immich ? { immich } : {}) }
}

/**
 * Unlink: the profile keeps what it showed (each contact field becomes its own edit, the name counts as edited), and
 * never links to that contact again by itself. Nothing changes in Google. A profile that is only the contact (no
 * Immich face) can't be unlinked; Remove from People is the way out.
 */
export async function unlinkContact(db: Db, id: number): Promise<void> {
  const p = await livePerson(db, id)
  if (!p.contactResource) throw new PeopleError(400, `${p.name} isn't linked to a contact`)
  if (!p.immichPersonId) throw new PeopleError(400, `${p.name} is only the contact; remove them from People instead`)
  const c = await contactByResource(db, p.contactResource)
  const fields = profileFields(p, c)
  const pLocal = (p.local ?? {}) as Record<string, Override | undefined>
  const local: Record<string, Override> = {}
  for (const [k, v] of Object.entries(pLocal)) if (v && !(CONTACT_FIELDS as readonly string[]).includes(k)) local[k] = v
  for (const f of CONTACT_FIELDS) {
    const value = fields[f].value
    if (!empty(value)) local[f] = { value, editedAt: pLocal[f]?.editedAt ?? new Date().toISOString(), base: null, state: 'local' }
  }
  await db.update(person).set({
    contactResource: null,
    notContacts: [...new Set([...(p.notContacts ?? []), p.contactResource])],
    local, nameEdited: true,
    photo: p.photo?.kind === 'google-contact' ? null : p.photo,
  }).where(eq(person.id, p.id))
}
