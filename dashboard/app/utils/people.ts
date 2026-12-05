import { prefillWord, type RelationType } from '~~/shared/relations'

// The People page and profiles (stage 3 people): labels and small rules the pages share. All dates are Nairobi days.

export type PersonRow = {
  id: number; name: string; relation: string | null; hasFace: boolean; lastSeenAt: string | null
  /** Photos together (0 without an Immich face); the effective birthday; whether this profile is you. */
  photos: number; birthday: { year?: number; month: number; day: number } | null; isMe: boolean
}
export type InboxFace = { immichId: string; photos: number }
export type InboxSuggestion = {
  key: string; kind: 'link' | 'relation'; text: string
  personId?: number; resourceName?: string; contactName?: string; contactDetail?: string
  names?: { immich: string; contact: string } | null
}
export type Inbox = { faces: InboxFace[]; suggestions: InboxSuggestion[] }
export type ContactHit = { resourceName: string; name: string; detail: string; heldBy?: { id: number; name: string; blocking: boolean } | null }
export type LinkField = 'name' | 'photo' | ContactFieldKey
export type LinkRow = { field: LinkField; profile: unknown; contact: unknown; canBoth: boolean }
export type LinkPreview = { rows: LinkRow[]; comes: LinkField[]; stays: LinkField[]; fillIns: string[]; immichName: string | null }
export type LinkAnswer = { ok?: true; fields: Partial<Record<LinkField, EditAnswer['contacts']>>; immich?: EditAnswer['immich'] }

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
  photo: { kind: 'immich-person' | 'immich-asset' | 'google-contact'; id: string; crop?: Crop } | null
  unsent: { name: boolean; photo: boolean }
  hasFace: boolean
  fields: { [K in ContactFieldKey]: Effective<FieldValue[K]> }
  links: { contact: 'linked' | 'deleted' | null; immich: boolean }
  contactPhoto: string | null
  etag: string | null
  immichId: string | null
  relations: { id: number; otherId: number; otherName: string; word: string }[]
  isMe: boolean
  together: { photos: number; first: string; last: string; recent: string[]; perYear: { year: number; photos: number }[]; perMonth: { month: string; photos: number }[] } | null
  seen: { events: { title: string; start: string }[]; places: { key: string; place: string; photos: number }[] }
}
export type EditAnswer = { ok: true; contacts: 'sent' | 'kept' | 'failed' | 'conflict' | 'no-contact'; immich?: 'renamed' | 'refused' | 'failed'; contactNow?: unknown }

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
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

// —— The redesigned People page and profile (people redesign §1, §2, §5) ——

/** The Nairobi day of `d` as a UTC midnight, for whole-day arithmetic. */
function nairobiDay(d: Date): number {
  const [y, m, day] = ymdNairobi.format(d).split('-').map(Number) as [number, number, number]
  return Date.UTC(y, m - 1, day)
}

/** Lately: seen in the last 30 Nairobi days (today is 0), newest first, at most 8; you're left out. */
export function latelyOf(rows: PersonRow[], now: Date): PersonRow[] {
  const today = nairobiDay(now)
  return rows
    .filter(r => !r.isMe && r.lastSeenAt && (today - nairobiDay(new Date(r.lastSeenAt))) / DAY_MS <= 30)
    .sort((a, b) => b.lastSeenAt!.localeCompare(a.lastSeenAt!))
    .slice(0, 8)
}

const weekdayDayMonth = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' })

/** Birthdays in the next 30 Nairobi days (today counts), soonest first; 29 Feb falls on 1 Mar; you're left out. */
export function birthdaysSoon(rows: PersonRow[], now: Date): { person: PersonRow; days: number; label: string }[] {
  const today = nairobiDay(now)
  const y = new Date(today).getUTCFullYear()
  const out: { person: PersonRow; days: number; label: string }[] = []
  for (const r of rows) {
    if (r.isMe || !r.birthday) continue
    let next = Date.UTC(y, r.birthday.month - 1, r.birthday.day)
    if (next < today) next = Date.UTC(y + 1, r.birthday.month - 1, r.birthday.day)
    const days = Math.round((next - today) / DAY_MS)
    if (days > 30) continue
    const label = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `${weekdayDayMonth.format(new Date(next)).replace(',', '')} · in ${days} days`
    out.push({ person: r, days, label })
  }
  return out.sort((a, b) => a.days - b.days || a.person.name.localeCompare(b.person.name))
}

/** "Today", "Yesterday", "28 Nov", "2 Jun 2025" (Nairobi days); empty when never. */
export function seenShort(iso: string | null, now: Date): string {
  if (!iso) return ''
  const days = (nairobiDay(now) - nairobiDay(new Date(iso))) / DAY_MS
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : dateLabel(iso, now)
}

/** The span of photos together: "Nov 2026", "Jan – Dec 2026" or "Jun 2024 – Mar 2026" (Nairobi months). */
export function spanLabel(first: string, last: string): string {
  const ym = (iso: string) => { const d = ymdNairobi.format(new Date(iso)); return { m: MONTHS[Number(d.slice(5, 7)) - 1]!, y: d.slice(0, 4) } }
  const a = ym(first), b = ym(last)
  if (a.y !== b.y) return `${a.m} ${a.y} – ${b.m} ${b.y}`
  return a.m === b.m ? `${a.m} ${a.y}` : `${a.m} – ${b.m} ${a.y}`
}

export type TogetherBar = { key: string; label: string; photos: number; pct: number; filter: { month?: string; year?: number } }

/** The profile's strip: a bar per month from the first to the last (gaps as 0), or per year past 24 months. */
export function togetherBars(perMonth: { month: string; photos: number }[]): TogetherBar[] {
  if (!perMonth.length) return []
  const sorted = [...perMonth].sort((a, b) => a.month.localeCompare(b.month))
  const idx = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1
  const first = idx(sorted[0]!.month), last = idx(sorted.at(-1)!.month)
  const bars: Omit<TogetherBar, 'pct'>[] = []
  if (last - first + 1 > 24) {
    const byYear = new Map<number, number>()
    for (const m of sorted) byYear.set(Number(m.month.slice(0, 4)), (byYear.get(Number(m.month.slice(0, 4))) ?? 0) + m.photos)
    for (let yr = Math.floor(first / 12); yr <= Math.floor(last / 12); yr++) bars.push({ key: String(yr), label: String(yr), photos: byYear.get(yr) ?? 0, filter: { year: yr } })
  } else {
    const byMonth = new Map(sorted.map(m => [m.month, m.photos]))
    for (let i = first; i <= last; i++) {
      const key = `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`
      bars.push({ key, label: MONTHS[i % 12]!, photos: byMonth.get(key) ?? 0, filter: { month: key } })
    }
  }
  const max = Math.max(1, ...bars.map(b => b.photos))
  return bars.map(b => ({ ...b, pct: (b.photos / max) * 100 }))
}

/** A WhatsApp chat link: digits only, a leading 0 read as Kenya (254); null for anything too short to be a number. */
export function waLink(phone: string): string | null {
  let digits = phone.replace(/\D/g, '')
  if (digits.startsWith('0')) digits = `254${digits.slice(1)}`
  return digits.length >= 7 ? `https://wa.me/${digits}` : null
}

/** A crop: fractions of the image's width (x, w) and height (y); square in pixels. */
export type Crop = { x: number; y: number; w: number }
/** The cropper's view: the image covers the square frame at zoom 1; dx/dy: the image's top-left in frame pixels (≤ 0). */
export type CropView = { imgW: number; imgH: number; frame: number; zoom: number; dx: number; dy: number }

const clampTo = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)

/** The stored crop for what the frame shows (panned back inside the image when it runs over). */
export function cropFromView(v: CropView): Crop {
  const s = (v.frame / Math.min(v.imgW, v.imgH)) * Math.max(1, v.zoom)
  const dx = clampTo(v.dx, v.frame - v.imgW * s, 0)
  const dy = clampTo(v.dy, v.frame - v.imgH * s, 0)
  return { x: -dx / s / v.imgW + 0, y: -dy / s / v.imgH + 0, w: v.frame / s / v.imgW }
}

/** Where the whole image sits (px) inside a `size`² box so that the crop fills the box: for small previews. */
export function cropBox(c: Crop, imgW: number, imgH: number, size: number): { width: number; height: number; left: number; top: number } {
  const width = size / c.w
  const height = width * (imgH / imgW)
  return { width, height, left: -c.x * width + 0, top: -c.y * height + 0 }
}

/** The view that shows a stored crop. */
export function viewFromCrop(c: Crop, imgW: number, imgH: number, frame: number): { zoom: number; dx: number; dy: number } {
  const s = frame / (c.w * imgW)
  return { zoom: s / (frame / Math.min(imgW, imgH)), dx: -c.x * imgW * s, dy: -c.y * imgH * s }
}

/** What a photo in the link comparison is, from its image path: their Immich face, the contact's photo, or one picked on People. */
export function linkPhotoLabel(path: string): string {
  if (path.includes('/immich-person/')) return 'Face from Immich'
  if (path.includes('/google-contact/')) return 'Contact photo'
  return 'Photo chosen on People'
}

/** The toast after a link: what Google took and didn't (each field went on its own), and the Immich rename. */
export function linkResultText(name: string, r: LinkAnswer): { kind: 'ok' | 'error'; text: string } {
  const parts = [`Linked ${name} to the Google contact`]
  const entries = Object.entries(r.fields) as [LinkField, EditAnswer['contacts']][]
  const sent = entries.filter(([, o]) => o === 'sent').map(([f]) => f)
  const missed = entries.filter(([, o]) => o !== 'sent').map(([f]) => f)
  if (sent.length) parts.push(`updated in Google: ${sent.join(', ')}`)
  if (missed.length) parts.push(`not sent to Google: ${missed.join(', ')} (Send again from the field)`)
  if (r.immich === 'renamed') parts.push('renamed in Immich')
  else if (r.immich) parts.push('not renamed in Immich')
  return { kind: missed.length || (r.immich && r.immich !== 'renamed') ? 'error' : 'ok', text: parts.join(' · ') }
}
