import sharp from 'sharp'
import { z } from 'zod'
import type { Db } from '../db/client'
import { HttpError } from '../lib/http'
import { getSourceConfig } from '../lib/sourceConfig'
import { getSetting, setSetting } from '../settings/store'
import { google } from '../sources/google/auth'
import { type ContactsClient, type GContact, GoogleApiError, contactsClient, hasContactsScope } from '../sources/google/contacts'
import { storeContacts } from '../sources/google/contactsJob'
import { type ImmichConfig, immichClient } from '../sources/immich/client'
import { refreshImmichPeople } from '../sources/immich/jobs'
import { type FieldKey, GOOGLE_FIELD, type Override, type PhotoPick, SEND_DEFAULTS, fromContact, sameValue, toContact } from './fields'
import { normName } from './match'
import { reconcilePeople } from './reconcile'
import { type ContactRow, type Person, contactByResource, getPerson, insertPerson, listPeople, personByContact, personByImmich, updatePerson } from './store'

export type Deps = { fetch: typeof fetch; now: () => Date }

/** A refused people action, with the HTTP status to answer. */
export class PeopleError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

export type ContactsOutcome = 'sent' | 'kept' | 'failed' | 'conflict' | 'no-contact'
export type ImmichOutcome = 'renamed' | 'refused' | 'failed'
export type EditAnswer = { ok: true; contacts: ContactsOutcome; immich?: ImmichOutcome; contactNow?: unknown }

const Phone = z.array(z.object({ value: z.string().trim().min(1).max(60), type: z.string().max(40).optional() })).max(20)
const Email = z.array(z.object({ value: z.string().trim().min(3).max(200), type: z.string().max(40).optional() })).max(20)
const Address = z.array(z.object({ formatted: z.string().trim().min(1).max(500), type: z.string().max(40).optional() })).max(10)
const Birthday = z.object({ year: z.number().int().min(1800).max(2200).optional(), month: z.number().int().min(1).max(12), day: z.number().int().min(1).max(31) }).nullable()
// A crop is a square in the source's pixels: x, y and w are fractions of its width and height (the height check waits
// for the image, where an overrun is clamped).
const Crop = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), w: z.number().min(0.02).max(1) })
  .refine(c => c.x + c.w <= 1 + 1e-9, 'The crop runs past the right edge')
const Photo = z.object({
  kind: z.enum(['immich-person', 'immich-asset', 'google-contact']),
  id: z.string().regex(/^[A-Za-z0-9-]{1,64}$/),
  crop: Crop.optional(),
}).strict().nullable()
const VALUES = {
  name: z.string().trim().min(1).max(120),
  phone: Phone, email: Email, address: Address, birthday: Birthday,
  notes: z.string().max(5000),
  photo: Photo,
  relationToMe: z.string().trim().max(40).nullable().transform(v => v || null),
  age: z.object({ age: z.number().int().min(0).max(130) }).nullable(),
} as const
export type EditField = keyof typeof VALUES
export const EDIT_FIELDS = Object.keys(VALUES) as EditField[]

export const SEND_DEFAULTS_KEY = 'people.sendDefaults'
export async function sendDefaults(db: Db): Promise<Record<FieldKey, boolean>> {
  return { ...SEND_DEFAULTS, ...await getSetting<Partial<Record<FieldKey, boolean>>>(db, SEND_DEFAULTS_KEY) }
}

/** The Contacts client, or why there's none: an edit then waits as "Not sent to Contacts". */
async function contactsFor(db: Db, deps: Deps): Promise<ContactsClient> {
  if (await google.status(db) !== 'connected') throw new Error('Google is not connected')
  if (!await hasContactsScope(db)) throw new Error('The Google sign-in has no Contacts permission yet')
  return contactsClient(await google.getAccessToken(db, deps.fetch, deps.now), deps.fetch)
}

/** Google refused because the contact changed since our copy (etag). */
const isConflict = (err: unknown) => err instanceof GoogleApiError
  && (err.status === 409 || (err.status === 400 && (err.reasons.includes('FAILED_PRECONDITION') || /etag/i.test(err.reason))))

const liveContact = (c: ContactRow | null) => c && !c.deletedAt ? c : null
const currentValue = (c: ContactRow | null, field: FieldKey) => c ? (fromContact(c.data) as Record<string, unknown>)[field] ?? null : null

async function setOverride(db: Db, p: Person, field: string, o: Override | null) {
  const local = { ...(p.local ?? {}) } as Record<string, unknown>
  if (o) local[field] = o
  else delete local[field]
  await updatePerson(db, p.id, { local })
  p.local = local
}

/** A square JPEG for a contact photo, from an Immich preview or face crop. */
async function photoBytes(db: Db, pick: PhotoPick, deps: Deps): Promise<string> {
  const cfg = await getSourceConfig<ImmichConfig>(db, 'immich')
  if (!cfg?.apiKey) throw new Error('Immich is not connected')
  const client = immichClient(cfg, deps.fetch)
  const res = pick.kind === 'immich-asset' ? await client.thumbnail(pick.id, 'preview') : await client.personThumbnail(pick.id)
  if (!res.ok) throw new HttpError(res.status, 'Immich image')
  const img = sharp(Buffer.from(await res.arrayBuffer())).rotate()
  const meta = await img.metadata()
  const side = Math.min(meta.width ?? 512, meta.height ?? 512, 720)
  return (await img.resize(side, side, { fit: 'cover' }).jpeg({ quality: 85 }).toBuffer()).toString('base64')
}

/**
 * Write one field to the linked contact (spec §6.2): only that field, with our etag. Success stores Google's answer and
 * drops the override. A changed contact (etag) is read again and nothing is written or kept: the caller shows the new
 * value and asks again. Any other failure keeps the value here as "Not sent to Contacts".
 */
async function sendField(db: Db, p: Person, c: ContactRow, field: FieldKey, value: unknown, deps: Deps): Promise<EditAnswer> {
  let client: ContactsClient
  try {
    client = await contactsFor(db, deps)
    const saved: GContact = field === 'photo'
      ? await client.updatePhoto(c.resourceName, await photoBytes(db, value as PhotoPick, deps))
      : await client.update(c.resourceName, { etag: c.etag, ...toContact(field, value, c.data) }, GOOGLE_FIELD[field])
    await storeContacts(db, [saved])
    await setOverride(db, p, field, null)
    return { ok: true, contacts: 'sent' }
  } catch (err) {
    if (isConflict(err)) {
      try {
        const fresh = await client!.get(c.resourceName)
        await storeContacts(db, [fresh])
        await setOverride(db, p, field, null)
        return { ok: true, contacts: 'conflict', contactNow: (fromContact(fresh) as Record<string, unknown>)[field] ?? null }
      } catch { /* fall through: kept as unsent */ }
    }
    console.warn(`[people] contact write failed (${field}): ${err instanceof Error ? err.message : String(err)}`)
    await setOverride(db, p, field, { value, editedAt: deps.now().toISOString(), base: currentValue(c, field), state: 'unsent' })
    return { ok: true, contacts: 'failed' }
  }
}

/**
 * Write a name into Immich (spec §7), then refresh the people snapshot so it shows at once. A key without the
 * permission (403) is remembered for Settings and not tried again by itself.
 */
export async function renameInImmich(db: Db, immichId: string, name: string, deps: Deps): Promise<ImmichOutcome> {
  try {
    const cfg = await getSourceConfig<ImmichConfig>(db, 'immich')
    if (!cfg?.apiKey) throw new Error('Immich is not connected')
    await immichClient(cfg, deps.fetch).renamePerson(immichId, name)
  } catch (err) {
    if (err instanceof HttpError && (err.status === 403 || err.status === 401)) {
      await setSetting(db, 'immich.canRename', false)
      return 'refused'
    }
    console.warn(`[people] Immich rename failed: ${err instanceof Error ? err.message : String(err)}`)
    return 'failed'
  }
  await setSetting(db, 'immich.canRename', true)
  try {
    await refreshImmichPeople(db, deps.fetch, deps.now)
    await reconcilePeople(db)
  } catch (err) {
    console.warn(`[people] Immich people refresh failed: ${err instanceof Error ? err.message : String(err)}`)
  }
  return 'renamed'
}

function parseValue<F extends EditField>(field: F, value: unknown): z.infer<typeof VALUES[F]> {
  const r = VALUES[field].safeParse(value)
  if (!r.success) throw new PeopleError(400, `Bad value for ${field}`)
  return r.data as z.infer<typeof VALUES[F]>
}

async function livePerson(db: Db, id: number): Promise<Person> {
  const p = await getPerson(db, id)
  if (!p || p.hiddenAt) throw new PeopleError(404, 'No such person')
  return p
}

/** One edit on a profile (spec §6.2): the dashboard always, Google and Immich only when asked. */
export async function applyEdit(
  db: Db, id: number,
  input: { field: EditField; value: unknown; sendToContacts?: boolean; renameInImmich?: boolean; etag?: string },
  deps: Deps,
): Promise<EditAnswer> {
  const p = await livePerson(db, id)
  const { field } = input
  if (!EDIT_FIELDS.includes(field)) throw new PeopleError(400, 'Unknown field')
  const value = parseValue(field, input.value)

  if (field === 'relationToMe') {
    await updatePerson(db, p.id, { relationToMe: value as string | null })
    return { ok: true, contacts: 'kept' }
  }
  if (field === 'age') {
    const age = value as { age: number } | null
    await updatePerson(db, p.id, { ageTyped: age?.age ?? null, ageTypedAt: age ? deps.now() : null })
    return { ok: true, contacts: 'kept' }
  }

  const c = p.contactResource ? await contactByResource(db, p.contactResource) : null
  const send = input.sendToContacts ?? (await sendDefaults(db))[field]

  if (field === 'name') {
    const name = value as string
    await updatePerson(db, p.id, { name, nameEdited: true })
    const answer: EditAnswer = { ok: true, contacts: !c ? 'no-contact' : 'kept' }
    const live = liveContact(c)
    if (send && live && staleForm(live, input.etag)) Object.assign(answer, staleConflict(live, 'name'))
    else if (send && live) Object.assign(answer, await sendField(db, p, live, 'name', name, deps))
    // A name kept here replaces any earlier one still waiting for Send again.
    else await setOverride(db, p, 'name', null)
    if (input.renameInImmich && p.immichPersonId) answer.immich = await renameInImmich(db, p.immichPersonId, name, deps)
    return answer
  }

  if (field === 'photo') {
    const pick = value as PhotoPick | null
    await updatePerson(db, p.id, { photo: pick })
    await setOverride(db, p, 'photo', null)
    if (!liveContact(c)) return { ok: true, contacts: 'no-contact' }
    return send && pick ? sendField(db, p, c!, 'photo', pick, deps) : { ok: true, contacts: 'kept' }
  }

  const live = liveContact(c)
  if (!live || !send) {
    await setOverride(db, p, field, { value, editedAt: deps.now().toISOString(), base: live ? currentValue(live, field) : null, state: 'local' })
    return { ok: true, contacts: live ? 'kept' : 'no-contact' }
  }
  if (staleForm(live, input.etag)) {
    await setOverride(db, p, field, null)
    return staleConflict(live, field)
  }
  return sendField(db, p, live, field, value, deps)
}

/** The form was filled from an older copy of the contact than the one stored now (a sync ran while it was open). */
const staleForm = (c: ContactRow, etag?: string) => Boolean(etag) && etag !== c.etag
const staleConflict = (c: ContactRow, field: FieldKey): EditAnswer => ({ ok: true, contacts: 'conflict', contactNow: currentValue(c, field) })

/** Send again: an edit that couldn't reach Google, with the contact as it is now. */
export async function resendField(db: Db, id: number, field: FieldKey, deps: Deps): Promise<EditAnswer> {
  const p = await livePerson(db, id)
  const o = (p.local as Record<string, Override | undefined>)[field]
  if (!o || o.state !== 'unsent') throw new PeopleError(404, 'Nothing waiting to be sent')
  const c = liveContact(p.contactResource ? await contactByResource(db, p.contactResource) : null)
  if (!c) return { ok: true, contacts: 'no-contact' }
  // Changed in Google since the edit: don't write over it. The value stays here, with what Contacts says beside it.
  if (field !== 'photo' && !sameValue(currentValue(c, field), o.base)) {
    await setOverride(db, p, field, { ...o, state: 'local' })
    return staleConflict(c, field)
  }
  return sendField(db, p, c, field, o.value, deps)
}

/** Use this: drop the dashboard's value so the field follows Contacts again. */
export async function useContactsValue(db: Db, id: number, field: FieldKey): Promise<void> {
  const p = await livePerson(db, id)
  await setOverride(db, p, field, null)
}

/** Remove from People: hidden and remembered; nothing changes in Google or Immich. */
export async function hidePerson(db: Db, id: number, at: Date): Promise<void> {
  await livePerson(db, id)
  await updatePerson(db, id, { hiddenAt: at })
}

/**
 * A new profile (spec §5, §7): from a contact (Add from contacts), from an unnamed face group given a name (written
 * to Immich), or from a face group attached to a contact (the contact's name goes to Immich).
 */
export async function createPerson(
  db: Db,
  input: { contact?: string; immichId?: string; name?: string },
  deps: Deps,
): Promise<{ id: number; immich?: ImmichOutcome }> {
  const contactRow = input.contact ? await contactByResource(db, input.contact) : null
  if (input.contact && (!contactRow || contactRow.deletedAt)) throw new PeopleError(404, 'No such contact')
  const holder = input.contact ? await personByContact(db, input.contact) : null

  if (!input.immichId) {
    if (!contactRow) throw new PeopleError(400, 'Give a contact, or a face group and a name')
    if (holder && !holder.hiddenAt) throw new PeopleError(409, 'That contact is already on the People page')
    if (holder) {
      await updatePerson(db, holder.id, { hiddenAt: null })
      return { id: holder.id }
    }
    const p = await insertPerson(db, { name: contactRow.displayName || input.contact!, contactResource: input.contact })
    await reconcilePeople(db)
    // An Immich profile of the same name merges into this one, which survives.
    return { id: (await personByContact(db, input.contact!))?.id ?? p.id }
  }

  if (await personByImmich(db, input.immichId)) throw new PeopleError(409, 'That face group already has a profile')
  if (holder) throw new PeopleError(409, 'That contact is already on the People page')
  const name = contactRow ? contactRow.displayName : parseValue('name', input.name)
  if (!name) throw new PeopleError(400, 'A name is needed')
  if (!contactRow) {
    const same = (await listPeople(db)).find(x => normName(x.name) === normName(name as string))
    if (same) throw new PeopleError(409, `${same.name} is already on the People page. If these are the same faces, merge them in Immich`)
  }
  const p = await insertPerson(db, { name, immichPersonId: input.immichId, contactResource: contactRow?.resourceName ?? null })
  const immich = await renameInImmich(db, input.immichId, name, deps)
  return { id: p.id, immich }
}
