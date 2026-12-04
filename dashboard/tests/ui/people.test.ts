import { ageLabel, birthdayLine, contactsStatus, immichRenameStatus, dateLabel, fieldMark, fieldText, relationWords, initialsOf, inboxSections, lastSeenLabel } from '../../app/utils/people'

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

describe('profile helpers', () => {
  // 09:00 in Nairobi on 3 Dec 2026
  const now = new Date('2026-12-03T06:00:00Z')

  test('birthdayLine: the date and how far away it is, with or without a year', () => {
    expect(birthdayLine({ month: 3, day: 12 }, now)).toBe('12 Mar (in 99 days)')
    expect(birthdayLine({ year: 1990, month: 3, day: 12 }, now)).toBe('12 Mar (in 99 days)')
    expect(birthdayLine({ month: 12, day: 3 }, now)).toBe('3 Dec (today)')
    expect(birthdayLine({ month: 12, day: 4 }, now)).toBe('4 Dec (tomorrow)')
    expect(birthdayLine({ month: 12, day: 2 }, now)).toBe('2 Dec (in 364 days)')
    expect(birthdayLine(null, now)).toBe('')
  })

  test('birthdayLine uses the Nairobi day, not UTC', () => {
    // 23:30 UTC on 3 Dec is already 4 Dec in Nairobi
    expect(birthdayLine({ month: 12, day: 4 }, new Date('2026-12-03T23:30:00Z'))).toBe('4 Dec (today)')
  })

  test('birthdayLine: 29 Feb in a year without one comes on 1 Mar', () => {
    expect(birthdayLine({ month: 2, day: 29 }, new Date('2027-02-28T09:00:00Z'))).toBe('29 Feb (tomorrow)')
  })

  test('ageLabel: a typed age is "about"', () => {
    expect(ageLabel({ age: 34, approx: true })).toBe('about 34')
    expect(ageLabel({ age: 34, approx: false })).toBe('34')
    expect(ageLabel(null)).toBe('')
  })

  test('fieldMark: the label for each mark', () => {
    expect(fieldMark({ value: [], mark: 'edited-here', contactSays: null })).toBe('Edited here')
    expect(fieldMark({ value: [], mark: 'not-sent', contactSays: null })).toBe('Not sent to Contacts')
    expect(fieldMark({ value: [], mark: null, contactSays: null })).toBe('')
  })

  test('fieldText: a field\'s value as one line', () => {
    expect(fieldText('phone', [{ value: '+254 700 000 001' }, { value: '+254 700 000 002', type: 'work' }])).toBe('+254 700 000 001, +254 700 000 002')
    expect(fieldText('email', [])).toBe('nothing')
    expect(fieldText('address', [{ formatted: '1 Example Road, Nairobi' }])).toBe('1 Example Road, Nairobi')
    expect(fieldText('birthday', { year: 1990, month: 3, day: 12 })).toBe('12 Mar 1990')
    expect(fieldText('birthday', { month: 3, day: 12 })).toBe('12 Mar')
    expect(fieldText('birthday', null)).toBe('nothing')
    expect(fieldText('notes', 'Likes tea')).toBe('Likes tea')
    expect(fieldText('notes', '')).toBe('nothing')
  })
})

test('relationWords: what the other is to this person, and back, from each Google gender', () => {
  // On Jane's profile, adding Mary as her mother:
  expect(relationWords('parent', 'female', 'female')).toEqual({ theirWord: 'mother', myWord: 'daughter' })
  expect(relationWords('child', 'female', 'male')).toEqual({ theirWord: 'son', myWord: 'mother' })
  expect(relationWords('partner', 'male', undefined)).toEqual({ theirWord: 'partner', myWord: 'husband' })
  expect(relationWords('sibling', null, null)).toEqual({ theirWord: 'sibling', myWord: 'sibling' })
  expect(relationWords('family', 'female', 'male')).toEqual({ theirWord: 'relative', myWord: 'relative' })
  expect(relationWords('friend', null, null)).toEqual({ theirWord: 'friend', myWord: 'friend' })
})

test('dateLabel: day and month this year, with the year otherwise; Nairobi days', () => {
  const now = new Date('2026-12-04T09:00:00Z')
  expect(dateLabel('2026-03-12T10:00:00Z', now)).toBe('12 Mar')
  expect(dateLabel('2014-06-01T22:30:00Z', now)).toBe('2 Jun 2014')
  expect(dateLabel('', now)).toBe('')
})

describe('Settings › People', () => {
  const now = new Date('2026-12-04T09:00:00Z')
  const s = (contacts: { connected: boolean; permission: boolean; lastRun: string | null }) => contacts

  test('contactsStatus: synced time, not connected, or reconnect for the Contacts permission', () => {
    expect(contactsStatus(s({ connected: true, permission: true, lastRun: '2026-12-04T11:05:00Z' }), now)).toEqual({ text: 'Synced 14:05', reconnect: false })
    expect(contactsStatus(s({ connected: true, permission: true, lastRun: '2026-12-02T11:05:00Z' }), now)).toEqual({ text: 'Synced 2 Dec, 14:05', reconnect: false })
    expect(contactsStatus(s({ connected: true, permission: true, lastRun: null }), now)).toEqual({ text: 'Not synced yet', reconnect: false })
    expect(contactsStatus(s({ connected: false, permission: false, lastRun: null }), now)).toEqual({ text: 'Not connected', reconnect: false })
    expect(contactsStatus(s({ connected: true, permission: false, lastRun: null }), now)).toEqual({ text: 'Reconnect Google to add Contacts', reconnect: true })
    // A token with the permission whose sign-in needs renewing is "not connected", not a permission problem.
    expect(contactsStatus(s({ connected: false, permission: true, lastRun: '2026-12-04T11:05:00Z' }), now)).toEqual({ text: 'Not connected', reconnect: false })
  })

  test('immichRenameStatus', () => {
    expect(immichRenameStatus(true)).toBe('Can rename people')
    expect(immichRenameStatus(false)).toBe("The Immich key can't rename people — make a key with the person.update permission in Immich")
    expect(immichRenameStatus(null)).toBe('Not checked yet')
  })
})
