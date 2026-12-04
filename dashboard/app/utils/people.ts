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

/** "Last seen today", "Last seen 3 Dec", or with the year when it isn't this one; empty when never. */
export function lastSeenLabel(iso: string | null, now: Date = new Date()): string {
  if (!iso) return ''
  const d = new Date(iso)
  const day = ymdNairobi.format(d)
  const today = ymdNairobi.format(now)
  if (day === today) return 'Last seen today'
  return `Last seen ${(day.slice(0, 4) === today.slice(0, 4) ? dayMonth : dayMonthYear).format(d)}`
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
