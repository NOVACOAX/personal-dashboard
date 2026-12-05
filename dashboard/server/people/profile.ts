import { type SQL, eq, inArray, or, sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { contact, person, personRelation } from '../db/schema'
import { HOME_TZ } from '../lib/dates'
import { queryRows } from '../lib/sql'
import { getSetting } from '../settings/store'
import { ageOf } from './age'
import { CONTACT_FIELDS, type ContactField, type EffectiveField, type FieldValues, type Override, effectiveField, fromContact } from './fields'
import { faceKey } from './faceImage'
import { type ContactRow, type Person, contactByResource, getPerson } from './store'

export type Profile = {
  id: number
  name: string
  nameEdited: boolean
  relationToMe: string | null
  /** The contact's Google gender, only to prefill relation words (no gender is stored on the profile). */
  gender: string | null
  age: { age: number; approx: boolean } | null
  ageTyped: { age: number; at: string } | null
  birthday: FieldValues['birthday']
  photo: Person['photo']
  /** A name or photo edit meant for Google that didn't get there (Send again). */
  unsent: { name: boolean; photo: boolean }
  hasFace: boolean
  fields: Record<ContactField, EffectiveField>
  links: { contact: 'linked' | 'deleted' | null; immich: boolean }
  /** The linked contact's own photo (not Google's letter avatar), as the id of a `google-contact` pick; else null. */
  contactPhoto: string | null
  /** The stored contact's etag, sent back with an edit so a sync that ran while the form was open is noticed. */
  etag: string | null
  immichId: string | null
  relations: { id: number; otherId: number; otherName: string; word: string }[]
  isMe: boolean
  together: { photos: number; first: string; last: string; recent: string[]; perYear: { year: number; photos: number }[]; perMonth: { month: string; photos: number }[] } | null
  /** `key`: what the photos endpoint's `place` takes. */
  seen: { events: { title: string; start: string }[]; places: { key: string; place: string; photos: number }[] }
}

const EMPTY: FieldValues = { name: '', phone: [], email: [], address: [], birthday: null, notes: '', photo: null }

/**
 * The contact fields as the profile shows them: the contact's values with the dashboard's own edits on top. A deleted
 * (or missing) contact no longer counts: only what was kept here remains, with nothing to compare against.
 */
export function profileFields(p: Pick<Person, 'local'>, c: ContactRow | null): Record<ContactField, EffectiveField> {
  const live = c && !c.deletedAt
  const values = live ? fromContact(c.data) : EMPTY
  const local = (p.local ?? {}) as Record<string, Override | undefined>
  return Object.fromEntries(CONTACT_FIELDS.map((f) => {
    const eff = effectiveField(f, values[f] as unknown, local[f])
    return [f, live ? eff : { ...eff, contactSays: null }]
  })) as Record<ContactField, EffectiveField>
}

/** The person's email addresses as the profile shows them, lower case (for calendar guests). */
export function effectiveEmails(fields: Record<ContactField, EffectiveField>): string[] {
  return ((fields.email.value ?? []) as FieldValues['email']).map(e => e.value.trim().toLowerCase()).filter(Boolean)
}

/** A place as the photos endpoint's `place` filter takes it: city and country (empty for none), URL-encoded. */
export const placeKey = (city: string, country: string | null) => encodeURIComponent(`${city}|${country ?? ''}`)

export const hasPerson = (immichId: string) => sql`data->'personIds' @> ${JSON.stringify([immichId])}::jsonb`
const anyGuest = (emails: string[]): SQL => sql`(${sql.join(emails.map(e => sql`data->'guests' @> ${JSON.stringify([e])}::jsonb`), sql` or `)})`

/** The contact's own photo: not one of Google's generated letter avatars. */
const contactPhoto = (c: ContactRow | null) => c && !c.deletedAt ? (c.data.photos ?? []).find(p => !p.default && p.url) ?? null : null

/** Where the person's face comes from (spec §10.1): the picked photo, else the Immich crop, else the contact photo. */
export async function facePath(db: Db, p: Person, c?: ContactRow | null): Promise<string | null> {
  if (p.photo?.crop) return `/api/images/person-face/${faceKey(p.id, p.photo)}`
  if (p.photo?.kind === 'google-contact') return `/api/images/google-contact/${p.photo.id}`
  if (p.photo?.kind === 'immich-asset') return `/api/photos/${p.photo.id}/thumbnail`
  if (p.photo?.kind === 'immich-person') return `/api/images/immich-person/${p.photo.id}`
  if (p.immichPersonId) return `/api/images/immich-person/${p.immichPersonId}`
  if (!p.contactResource) return null
  const row = c === undefined ? await contactByResource(db, p.contactResource) : c
  return contactPhoto(row) ? `/api/images/google-contact/${p.contactResource.replace(/^people\//, '')}` : null
}

async function together(db: Db, immichId: string, tz: string): Promise<Profile['together']> {
  const [sum] = await queryRows<{ n: number; first: string | Date | null; last: string | Date | null }>(db, sql`
    select count(*)::int as n, min(start_at) as first, max(start_at) as last from event where source = 'immich' and ${hasPerson(immichId)}`)
  if (!sum?.n) return { photos: 0, first: '', last: '', recent: [], perYear: [], perMonth: [] }
  const recent = await queryRows<{ id: string }>(db, sql`
    select data->>'assetId' as id from event where source = 'immich' and ${hasPerson(immichId)} order by start_at desc limit 12`)
  const perYear = await queryRows<{ year: number; photos: number }>(db, sql`
    select extract(year from start_at at time zone ${tz})::int as year, count(*)::int as photos
    from event where source = 'immich' and ${hasPerson(immichId)} group by 1 order by 1`)
  const perMonth = await queryRows<{ month: string; photos: number }>(db, sql`
    select to_char(start_at at time zone ${tz}, 'YYYY-MM') as month, count(*)::int as photos
    from event where source = 'immich' and ${hasPerson(immichId)} group by 1 order by 1`)
  return { photos: sum.n, first: new Date(sum.first!).toISOString(), last: new Date(sum.last!).toISOString(), recent: recent.map(r => r.id), perYear, perMonth }
}

async function seen(db: Db, immichId: string | null, emails: string[], now: Date): Promise<Profile['seen']> {
  const events = emails.length
    ? await queryRows<{ title: string; start: string | Date }>(db, sql`
        select coalesce(data->>'title', '') as title, start_at as start from event
        where source = 'calendar' and start_at < ${now.toISOString()} and ${anyGuest(emails)}
        order by start_at desc limit 20`)
    : []
  const rows = immichId
    ? await queryRows<{ city: string; country: string | null; n: number }>(db, sql`
        select data->>'city' as city, data->>'country' as country, count(*)::int as n from event
        where source = 'immich' and ${hasPerson(immichId)} and coalesce(data->>'city', '') <> ''
        group by 1, 2 order by 3 desc, 1 limit 10`)
    : []
  // The place's country is named only when it isn't the one most of their photos are in.
  const byCountry = new Map<string, number>()
  for (const r of rows) if (r.country) byCountry.set(r.country, (byCountry.get(r.country) ?? 0) + r.n)
  const home = [...byCountry].sort((a, b) => b[1] - a[1])[0]?.[0]
  return {
    events: events.map(e => ({ title: e.title, start: new Date(e.start).toISOString() })),
    places: rows.map(r => ({ key: placeKey(r.city, r.country), place: r.country && r.country !== home ? `${r.city}, ${r.country}` : r.city, photos: r.n })),
  }
}

/** Relations seen from `id`'s side: the word is what the other person is to them. */
async function relationsOf(db: Db, id: number) {
  const rels = await db.select().from(personRelation).where(or(eq(personRelation.aId, id), eq(personRelation.bId, id)))
  if (!rels.length) return []
  const others = rels.map(r => r.aId === id ? r.bId : r.aId)
  const names = new Map((await db.select({ id: person.id, name: person.name, hiddenAt: person.hiddenAt }).from(person).where(inArray(person.id, others)))
    .filter(p => !p.hiddenAt).map(p => [p.id, p.name]))
  return rels.filter(r => names.has(r.aId === id ? r.bId : r.aId)).map((r) => {
    const mineIsA = r.aId === id
    const otherId = mineIsA ? r.bId : r.aId
    return { id: r.id, otherId, otherName: names.get(otherId)!, word: mineIsA ? r.bWord : r.aWord }
  }).sort((a, b) => a.otherName.localeCompare(b.otherName))
}

/** One profile, or null for a missing or removed one. */
const isUnsent = (p: Person, f: 'name' | 'photo') => ((p.local ?? {}) as Record<string, Override | undefined>)[f]?.state === 'unsent'

export async function buildProfile(db: Db, id: number, now: Date, tz = HOME_TZ): Promise<Profile | null> {
  const p = await getPerson(db, id)
  if (!p || p.hiddenAt) return null
  const c = p.contactResource ? await contactByResource(db, p.contactResource) : null
  const fields = profileFields(p, c)
  const birthday = fields.birthday.value as FieldValues['birthday']
  return {
    id: p.id,
    name: p.name,
    nameEdited: p.nameEdited,
    relationToMe: p.relationToMe,
    gender: (c && !c.deletedAt ? c.data.genders?.find(g => g.value)?.value : null) ?? null,
    age: ageOf({ birthday, ageTyped: p.ageTyped, ageTypedAt: p.ageTypedAt }, now, tz),
    ageTyped: p.ageTyped != null && p.ageTypedAt ? { age: p.ageTyped, at: p.ageTypedAt.toISOString() } : null,
    birthday,
    photo: p.photo ?? null,
    unsent: { name: isUnsent(p, 'name'), photo: isUnsent(p, 'photo') },
    hasFace: (await facePath(db, p, c)) !== null,
    fields,
    isMe: (await getSetting<number>(db, ME_KEY)) === p.id,
    links: { contact: !p.contactResource ? null : c && !c.deletedAt ? 'linked' : 'deleted', immich: Boolean(p.immichPersonId) },
    contactPhoto: c && contactPhoto(c) ? c.resourceName.replace(/^people\//, '') : null,
    etag: c && !c.deletedAt ? c.etag : null,
    immichId: p.immichPersonId,
    relations: await relationsOf(db, p.id),
    together: p.immichPersonId ? await together(db, p.immichPersonId, tz) : null,
    seen: await seen(db, p.immichPersonId, effectiveEmails(fields), now),
  }
}

/** When each person was last seen: their newest photo, or their newest past calendar event (by guest email). */
export async function lastSeenAll(db: Db, people: Person[], now: Date): Promise<Map<number, string | null>> {
  const photoRows = await queryRows<{ pid: string; at: string | Date }>(db, sql`
    select pid, max(start_at) as at from event, jsonb_array_elements_text(data->'personIds') as pid
    where source = 'immich' and jsonb_typeof(data->'personIds') = 'array' group by pid`)
  const photoAt = new Map(photoRows.map(r => [r.pid, new Date(r.at).getTime()]))
  const guestRows = await queryRows<{ g: string; at: string | Date }>(db, sql`
    select g, max(start_at) as at from event, jsonb_array_elements_text(data->'guests') as g
    where source = 'calendar' and start_at < ${now.toISOString()} and jsonb_typeof(data->'guests') = 'array' group by g`)
  const guestAt = new Map(guestRows.map(r => [r.g.toLowerCase(), new Date(r.at).getTime()]))
  const linked = people.map(p => p.contactResource).filter((r): r is string => Boolean(r))
  const contacts = new Map(linked.length
    ? (await db.select().from(contact).where(inArray(contact.resourceName, linked)) as ContactRow[]).map(c => [c.resourceName, c])
    : [])
  const out = new Map<number, string | null>()
  for (const p of people) {
    let best = p.immichPersonId ? photoAt.get(p.immichPersonId) ?? 0 : 0
    for (const e of effectiveEmails(profileFields(p, p.contactResource ? contacts.get(p.contactResource) ?? null : null))) best = Math.max(best, guestAt.get(e) ?? 0)
    out.set(p.id, best ? new Date(best).toISOString() : null)
  }
  return out
}

/** Whether each person has a face to show, without a query per person. */
export async function facesAll(db: Db, people: Person[]): Promise<Map<number, boolean>> {
  const linked = people.filter(p => !p.photo && !p.immichPersonId && p.contactResource).map(p => p.contactResource!)
  const contacts = new Map(linked.length
    ? (await db.select().from(contact).where(inArray(contact.resourceName, linked)) as ContactRow[]).map(c => [c.resourceName, c])
    : [])
  return new Map(people.map(p => [p.id, Boolean(p.photo || p.immichPersonId || contactPhoto(contacts.get(p.contactResource ?? '') ?? null))]))
}

/** Photos together per profile (0 without an Immich person), from one grouped query. */
export async function photosAll(db: Db, people: Person[]): Promise<Map<number, number>> {
  const rows = await queryRows<{ pid: string; n: number }>(db, sql`
    select pid, count(*)::int as n from event, jsonb_array_elements_text(data->'personIds') as pid
    where source = 'immich' and jsonb_typeof(data->'personIds') = 'array' group by pid`)
  const byImmich = new Map(rows.map(r => [r.pid, r.n]))
  return new Map(people.map(p => [p.id, p.immichPersonId ? byImmich.get(p.immichPersonId) ?? 0 : 0]))
}

/** Each profile's effective birthday (the contact's, or one edited here), from one contacts query. */
export async function birthdaysAll(db: Db, people: Person[]): Promise<Map<number, FieldValues['birthday']>> {
  const linked = people.map(p => p.contactResource).filter((r): r is string => Boolean(r))
  const contacts = new Map(linked.length
    ? (await db.select().from(contact).where(inArray(contact.resourceName, linked)) as ContactRow[]).map(c => [c.resourceName, c])
    : [])
  return new Map(people.map(p => [p.id, profileFields(p, p.contactResource ? contacts.get(p.contactResource) ?? null : null).birthday.value as FieldValues['birthday']]))
}

export const ME_KEY = 'people.me'
