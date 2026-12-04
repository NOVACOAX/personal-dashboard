import { initialsOf, inboxSections, lastSeenLabel } from '../../app/utils/people'

const now = new Date('2026-12-04T09:00:00Z')

test('lastSeenLabel: today, this year, another year, never', () => {
  expect(lastSeenLabel('2026-12-04T05:00:00Z', now)).toBe('Last seen today')
  // 3 Dec 22:30 UTC is 4 Dec in Nairobi.
  expect(lastSeenLabel('2026-12-03T22:30:00Z', now)).toBe('Last seen today')
  expect(lastSeenLabel('2026-12-03T10:00:00Z', now)).toBe('Last seen 3 Dec')
  expect(lastSeenLabel('2025-12-03T10:00:00Z', now)).toBe('Last seen 3 Dec 2025')
  expect(lastSeenLabel(null, now)).toBe('')
})

test('inboxSections drops empty ones and counts the rest', () => {
  expect(inboxSections({ faces: [], suggestions: [] }, 0)).toEqual([])
  expect(inboxSections({ faces: [{ immichId: 'u1', photos: 7 }], suggestions: [] }, 3)).toEqual([
    { id: 'add', title: 'Add from contacts', count: 3 },
    { id: 'faces', title: 'Faces to name', count: 1 },
  ])
  expect(inboxSections({ faces: [], suggestions: [{ key: 'k', kind: 'link', text: 't' }] }, 0)).toEqual([
    { id: 'suggestions', title: 'Suggestions', count: 1 },
  ])
})

test('initials from the first two words', () => {
  expect(initialsOf('Amani Test')).toBe('AT')
  expect(initialsOf('  zoë ')).toBe('Z')
  expect(initialsOf('')).toBe('?')
})
