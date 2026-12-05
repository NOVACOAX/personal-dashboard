import type { GContact } from '../sources/google/contacts'

/** The fields a profile can edit (spec §6.2). */
export type FieldKey = 'name' | 'phone' | 'email' | 'address' | 'birthday' | 'notes' | 'photo'
export const FIELD_KEYS: FieldKey[] = ['name', 'phone', 'email', 'address', 'birthday', 'notes', 'photo']
/** The contact fields the profile's editor lists (name and photo have their own places). */
export const CONTACT_FIELDS = ['phone', 'email', 'address', 'birthday', 'notes'] as const
export type ContactField = typeof CONTACT_FIELDS[number]

/** Whether an edit goes to Google by default (Settings › People can change each). Name and photo start off. */
export const SEND_DEFAULTS: Record<FieldKey, boolean> = { name: false, phone: true, email: true, address: true, birthday: true, notes: true, photo: false }

/** The People API field each one is written to (`updatePersonFields`). */
export const GOOGLE_FIELD: Record<FieldKey, string> = {
  name: 'names', phone: 'phoneNumbers', email: 'emailAddresses', address: 'addresses', birthday: 'birthdays', notes: 'biographies', photo: 'photos',
}

export type Birthday = { year?: number; month: number; day: number }
/** Fractions of the source image's width (x, w) and height (y); the crop is square in pixels. */
export type Crop = { x: number; y: number; w: number }
/** The profile's chosen face. `google-contact`: the linked contact's own photo, `id` without `people/`. */
export type PhotoPick = { kind: 'immich-person' | 'immich-asset' | 'google-contact'; id: string; crop?: Crop }
export type FieldValues = {
  name: string
  phone: { value: string; type?: string }[]
  email: { value: string; type?: string }[]
  address: { formatted: string; type?: string }[]
  birthday: Birthday | null
  notes: string
  photo: PhotoPick | null
}

/**
 * An edit kept on the dashboard, in `person.local[field]`. `base`: the contact's value when the edit was made, so a
 * later change in Google shows as "Contacts says". `state`: `local` (kept here on purpose) or `unsent` (meant for
 * Google, but the write failed).
 */
export type Override<T = unknown> = { value: T; editedAt: string; base: T | null; state: 'local' | 'unsent' }
export type EffectiveField<T = unknown> = { value: T; mark: null | 'edited-here' | 'not-sent'; contactSays: T | null }

const typed = <T extends { type?: string }>(o: T): { type?: string } => o.type ? { type: o.type } : {}

/** A contact's fields in the dashboard's shape. The photo is never the contact's: it's a pick from Immich. */
export function fromContact(c: GContact): FieldValues {
  const bd = (c.birthdays ?? []).find(b => b.date?.month && b.date?.day)?.date
  return {
    name: c.names?.find(n => n.displayName?.trim())?.displayName?.trim() ?? '',
    phone: (c.phoneNumbers ?? []).filter(p => p.value).map(p => ({ value: p.value, ...typed(p) })),
    email: (c.emailAddresses ?? []).filter(e => e.value).map(e => ({ value: e.value, ...typed(e) })),
    address: (c.addresses ?? []).map(a => ({ formatted: a.formattedValue ?? [a.streetAddress, a.city, a.country].filter(Boolean).join(', '), ...typed(a) }))
      .filter(a => a.formatted),
    birthday: bd ? { ...(bd.year ? { year: bd.year } : {}), month: bd.month!, day: bd.day! } : null,
    notes: c.biographies?.find(b => b.value)?.value ?? '',
    photo: null,
  }
}

/**
 * The body for `updateContact`: exactly one Google field. The photo has its own call (`updateContactPhoto`). With the
 * contact as Google has it (`current`), a list entry that wasn't changed goes back as Google's own object (its street,
 * city and other parts kept), not rebuilt from the one line shown here.
 */
export function toContact(field: FieldKey, value: unknown, current?: GContact): Partial<GContact> {
  const keep = <G extends { type?: string; metadata?: unknown }>(built: G, originals: G[] | undefined, text: (g: G) => string): G => {
    const hit = (originals ?? []).find(o => text(o) === text(built) && (o.type ?? '') === (built.type ?? ''))
    if (!hit) return built
    const { metadata: _m, ...rest } = hit
    return rest as G
  }
  const addrText = (a: { formattedValue?: string; streetAddress?: string; city?: string; country?: string }) =>
    a.formattedValue ?? [a.streetAddress, a.city, a.country].filter(Boolean).join(', ')
  switch (field) {
    case 'name': return { names: [{ unstructuredName: String(value) }] }
    case 'phone': return { phoneNumbers: (value as FieldValues['phone']).map(p => keep({ value: p.value, ...typed(p) }, current?.phoneNumbers, g => g.value)) }
    case 'email': return { emailAddresses: (value as FieldValues['email']).map(e => keep({ value: e.value, ...typed(e) }, current?.emailAddresses, g => g.value)) }
    case 'address': return { addresses: (value as FieldValues['address']).map(a => keep({ formattedValue: a.formatted, ...typed(a) }, current?.addresses, addrText)) }
    case 'birthday': return { birthdays: value ? [{ date: value as Birthday }] : [] }
    case 'notes': return { biographies: value ? [{ value: String(value), contentType: 'TEXT_PLAIN' }] : [] }
    case 'photo': return {}
  }
}

/** Values compared as Google would store them (key order ignored). */
export function sameValue(a: unknown, b: unknown): boolean {
  const norm = (v: unknown): unknown => Array.isArray(v) ? v.map(norm)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([x], [y]) => x.localeCompare(y)).map(([k, x]) => [k, norm(x)]))
      : v ?? null
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b))
}

/**
 * What a field shows: the contact's value, or the dashboard's own edit (marked), with what Contacts says now when
 * it changed in Google after the edit (spec §6.3).
 */
export function effectiveField<T>(_field: FieldKey, contactValue: T, override?: Override<T>): EffectiveField<T> {
  if (!override) return { value: contactValue, mark: null, contactSays: null }
  return {
    value: override.value,
    mark: override.state === 'unsent' ? 'not-sent' : 'edited-here',
    contactSays: sameValue(contactValue, override.base) ? null : contactValue,
  }
}
