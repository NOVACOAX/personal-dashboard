import { prefillWord, type RelationType } from '~~/shared/relations'

// The People page and profiles (stage 3 people): labels and small rules the pages share. All dates are Nairobi days.

export type PersonRow = { id: number; name: string; relation: string | null; hasFace: boolean; lastSeenAt: string | null }
export type InboxFace = { immichId: string; photos: number }
export type InboxSuggestion = {
  key: string; kind: 'link' | 'relation'; text: string
  personId?: number; resourceName?: string; contactName?: string; contactDetail?: string
  names?: { immich: string; contact: string } | null
}
export type Inbox = { faces: InboxFace[]; suggestions: InboxSuggestion[] }
export type ContactHit = { resourceName: string; name: string; detail: string }

const dayMonth = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', day: 'numeric', month: 'short' })
const dayMonthYear = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', day: 'numeric', month: 'short', year: 'numeric' })
const ymdNairobi = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit' })

/** "12 Mar" this year, "2 Jun 2014" another year (Nairobi days); empty for no date. */
export function dateLabel(iso: string | null, now: Date = new Date()): string {
  if (!iso) return ''
  const d = new Date(iso)
  return (ymdNairobi.format(d).slice(0, 4) === ymdNairobi.format(now).slice(0, 4) ? dayMonth : dayMonthYear).format(d)
}

/** "Last seen today", "Last seen 3 Dec", or with the year when it isn't this one; empty when never. */
export function lastSeenLabel(iso: string | null, now: Date = new Date()): string {
  if (!iso) return ''
  if (ymdNairobi.format(new Date(iso)) === ymdNairobi.format(now)) return 'Last seen today'
  return `Last seen ${dateLabel(iso, now)}`
}

export type InboxSection = { id: 'add' | 'faces' | 'suggestions'; title: string; count: number }

/** The People page's to-do sections with their counts; empty ones stay out of the way. */
export function inboxSections(inbox: Inbox | null, contactsToAdd: number): InboxSection[] {
  const all: InboxSection[] = [
    { id: 'add', title: 'Add from contacts', count: contactsToAdd },
    { id: 'faces', title: 'Faces to name', count: inbox?.faces.length ?? 0 },
    { id: 'suggestions', title: 'Suggestions', count: inbox?.suggestions.length ?? 0 },
  ]
  return all.filter(s => s.count > 0)
}

/** Up to two letters for a face that has no picture. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  return words.slice(0, 2).map(w => Array.from(w)[0]!.toUpperCase()).join('') || '?'
}

// —— The profile ——

export type Birthday = { year?: number; month: number; day: number }
export type ContactFieldKey = 'phone' | 'email' | 'address' | 'birthday' | 'notes'
export type FieldValue = {
  phone: { value: string; type?: string }[]
  email: { value: string; type?: string }[]
  address: { formatted: string; type?: string }[]
  birthday: Birthday | null
  notes: string
}
export type Effective<T = unknown> = { value: T; mark: null | 'edited-here' | 'not-sent'; contactSays: T | null }
export type Profile = {
  id: number
  name: string
  nameEdited: boolean
  relationToMe: string | null
  gender: string | null
  age: { age: number; approx: boolean } | null
  ageTyped: { age: number; at: string } | null
  birthday: Birthday | null
  photo: { kind: 'immich-person' | 'immich-asset'; id: string } | null
  unsent: { name: boolean; photo: boolean }
  hasFace: boolean
  fields: { [K in ContactFieldKey]: Effective<FieldValue[K]> }
  links: { contact: 'linked' | 'deleted' | null; immich: boolean }
  etag: string | null
  immichId: string | null
  relations: { id: number; otherId: number; otherName: string; word: string }[]
  together: { photos: number; first: string; last: string; recent: string[]; perYear: { year: number; photos: number }[] } | null
  seen: { events: { title: string; start: string }[]; places: { place: string; photos: number }[] }
}
export type EditAnswer = { ok: true; contacts: 'sent' | 'kept' | 'failed' | 'conflict' | 'no-contact'; immich?: 'renamed' | 'refused' | 'failed'; contactNow?: unknown }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAY_MS = 86_400_000

/** "12 Mar (in 99 days)", "(today)", "(tomorrow)": the next birthday counted in Nairobi days. 29 Feb falls on 1 Mar. */
export function birthdayLine(b: Birthday | null, now: Date = new Date()): string {
  if (!b) return ''
  const [y, m, d] = ymdNairobi.format(now).split('-').map(Number) as [number, number, number]
  const today = Date.UTC(y, m - 1, d)
  let next = Date.UTC(y, b.month - 1, b.day)
  if (next < today) next = Date.UTC(y + 1, b.month - 1, b.day)
  const days = Math.round((next - today) / DAY_MS)
  const when = days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`
  return `${b.day} ${MONTHS[b.month - 1]} (${when})`
}

/** "34", or "about 34" for an age that was typed rather than worked out from a full birthday. */
export function ageLabel(a: { age: number; approx: boolean } | null): string {
  return a ? (a.approx ? `about ${a.age}` : String(a.age)) : ''
}

/** The mark beside a field the dashboard holds its own value for. */
export function fieldMark(f: Pick<Effective, 'mark'>): string {
  return f.mark === 'edited-here' ? 'Edited here' : f.mark === 'not-sent' ? 'Not sent to Contacts' : ''
}

/** A field's value on one line (for "Contacts says: …"). */
export function fieldText<K extends ContactFieldKey>(field: K, value: FieldValue[K] | null): string {
  let text = ''
  if (field === 'birthday') {
    const b = value as Birthday | null
    text = b ? `${b.day} ${MONTHS[b.month - 1]}${b.year ? ` ${b.year}` : ''}` : ''
  } else if (field === 'notes') {
    text = (value as string | null) ?? ''
  } else {
    text = ((value ?? []) as { value?: string; formatted?: string }[]).map(v => v.value ?? v.formatted ?? '').filter(Boolean).join(', ')
  }
  return text || 'nothing'
}

/** The kinds the relation form offers, as what the other person is to this one. */
export type RelationKind = 'partner' | 'parent' | 'child' | 'sibling' | 'family' | 'friend' | 'colleague'
export const RELATION_KINDS: { id: RelationKind; label: string }[] = [
  { id: 'partner', label: 'partner' }, { id: 'parent', label: 'parent' }, { id: 'child', label: 'child' },
  { id: 'sibling', label: 'sibling' }, { id: 'family', label: 'other family' }, { id: 'friend', label: 'friend' },
  { id: 'colleague', label: 'colleague' },
]

/**
 * The words to start the relation form with: `theirWord`, what the other person is to this one (shown on this
 * profile), and `myWord`, what this one is to them; each from that person's Google gender when there is one.
 */
export function relationWords(kind: RelationKind, myGender?: string | null, otherGender?: string | null): { theirWord: string; myWord: string } {
  const type: RelationType = kind === 'child' ? 'parent' : kind
  const [theirSide, mySide] = kind === 'child' ? ['b', 'a'] as const : ['a', 'b'] as const
  return { theirWord: prefillWord(type, theirSide, otherGender ?? undefined), myWord: prefillWord(type, mySide, myGender ?? undefined) }
}

// —— Settings › People ——

export type PeopleSettings = {
  sendDefaults: Record<string, boolean>
  contacts: { connected: boolean; permission: boolean; lastRun: string | null }
  immich: { canRename: boolean | null }
}
const hourMinute = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** The Google Contacts line: "Synced 14:05" (with the day when not today), "Not connected", or the reconnect ask. */
export function contactsStatus(c: PeopleSettings['contacts'], now: Date = new Date()): { text: string; reconnect: boolean } {
  if (!c.connected) return { text: 'Not connected', reconnect: false }
  if (!c.permission) return { text: 'Reconnect Google to add Contacts', reconnect: true }
  if (!c.lastRun) return { text: 'Not synced yet', reconnect: false }
  const d = new Date(c.lastRun)
  const time = hourMinute.format(d)
  return { text: ymdNairobi.format(d) === ymdNairobi.format(now) ? `Synced ${time}` : `Synced ${dateLabel(c.lastRun, now)}, ${time}`, reconnect: false }
}

/** Whether names can be written into Immich, as the last rename found out. */
export function immichRenameStatus(canRename: boolean | null): string {
  return canRename === true ? 'Can rename people'
    : canRename === false ? "The Immich key can't rename people — make a key with the person.update permission in Immich"
      : 'Not checked yet'
}
