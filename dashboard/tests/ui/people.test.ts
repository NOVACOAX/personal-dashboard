import { type PersonRow, birthdaysSoon, cropBox, cropFromView, latelyOf, linkResultText, linkPhotoLabel, seenShort, spanLabel, togetherBars, viewFromCrop, waLink } from '../../app/utils/people'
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

const row = (id: number, over: Partial<PersonRow> = {}): PersonRow =>
  ({ id, name: `Person ${id}`, relation: null, hasFace: true, lastSeenAt: null, photos: 0, birthday: null, isMe: false, ...over })

describe('the People page', () => {
  test('Lately: seen in the last 30 Nairobi days, newest first, at most 8, never you', () => {
    const rows = [
      row(1, { lastSeenAt: '2026-11-04T10:00:00Z' }), // 30 days ago: in
      row(2, { lastSeenAt: '2026-11-03T10:00:00Z' }), // 31 days: out
      row(3, { lastSeenAt: '2026-12-04T05:00:00Z', isMe: true }),
      row(4, { lastSeenAt: '2026-12-03T22:30:00Z' }), // today in Nairobi
      ...Array.from({ length: 9 }, (_, i) => row(10 + i, { lastSeenAt: `2026-11-${String(20 + i).padStart(2, '0')}T10:00:00Z` })),
    ]
    const ids = latelyOf(rows, now).map(r => r.id)
    expect(ids).toHaveLength(8)
    expect(ids[0]).toBe(4)
    expect(ids).not.toContain(2)
    expect(ids).not.toContain(3)
    expect(latelyOf([row(1, { lastSeenAt: '2026-11-04T10:00:00Z' })], now).map(r => r.id)).toEqual([1])
  })

  test('Birthdays soon: the next 30 days, soonest first, with day names', () => {
    const rows = [
      row(1, { birthday: { month: 12, day: 12 } }),
      row(2, { birthday: { month: 12, day: 4 } }),
      row(3, { birthday: { month: 12, day: 5 } }),
      row(4, { birthday: { month: 1, day: 3 } }),
      row(5, { birthday: { month: 1, day: 4 } }), // 31 days
      row(6, { birthday: { month: 12, day: 6 }, isMe: true }),
      row(7),
    ]
    expect(birthdaysSoon(rows, now).map(b => [b.person.id, b.days, b.label])).toEqual([
      [2, 0, 'Today'], [3, 1, 'Tomorrow'], [1, 8, 'Sat 12 Dec · in 8 days'], [4, 30, 'Sun 3 Jan · in 30 days'],
    ])
  })

  test('29 Feb counts on 1 Mar in other years', () => {
    expect(birthdaysSoon([row(1, { birthday: { month: 2, day: 29 } })], new Date('2027-02-10T09:00:00Z'))[0]).toMatchObject({ days: 19, label: 'Mon 1 Mar · in 19 days' })
  })

  test('seenShort', () => {
    expect(seenShort('2026-12-03T22:30:00Z', now)).toBe('Today')
    expect(seenShort('2026-12-03T10:00:00Z', now)).toBe('Yesterday')
    expect(seenShort('2026-11-28T10:00:00Z', now)).toBe('28 Nov')
    expect(seenShort('2025-06-02T10:00:00Z', now)).toBe('2 Jun 2025')
    expect(seenShort(null, now)).toBe('')
  })
})

describe('the profile', () => {
  test('one bar per month across the span, gaps included', () => {
    const bars = togetherBars([{ month: '2026-01', photos: 8 }, { month: '2026-03', photos: 16 }])
    expect(bars).toEqual([
      { key: '2026-01', label: 'Jan', photos: 8, pct: 50, filter: { month: '2026-01' } },
      { key: '2026-02', label: 'Feb', photos: 0, pct: 0, filter: { month: '2026-02' } },
      { key: '2026-03', label: 'Mar', photos: 16, pct: 100, filter: { month: '2026-03' } },
    ])
    expect(togetherBars([])).toEqual([])
  })

  test('one bar per year once the span passes 24 months', () => {
    const bars = togetherBars([{ month: '2023-11', photos: 2 }, { month: '2024-02', photos: 1 }, { month: '2026-01', photos: 4 }])
    expect(bars.map(b => [b.label, b.photos, b.filter])).toEqual([
      ['2023', 2, { year: 2023 }], ['2024', 1, { year: 2024 }], ['2025', 0, { year: 2025 }], ['2026', 4, { year: 2026 }],
    ])
  })

  test('WhatsApp links from Kenyan numbers', () => {
    expect(waLink('+254 700 000 001')).toBe('https://wa.me/254700000001')
    expect(waLink('0700 000 001')).toBe('https://wa.me/254700000001')
    expect(waLink('12345')).toBeNull()
  })

  test('the cropper\'s view and the stored crop turn into each other', () => {
    const img = { imgW: 1600, imgH: 1200, frame: 300 }
    expect(cropFromView({ ...img, zoom: 1, dx: 0, dy: 0 })).toEqual({ x: 0, y: 0, w: 0.75 })
    const v = { ...img, zoom: 2.5, dx: -120, dy: -80 }
    const back = viewFromCrop(cropFromView(v), img.imgW, img.imgH, img.frame)
    expect(back.zoom).toBeCloseTo(2.5, 6)
    expect(back.dx).toBeCloseTo(-120, 6)
    expect(back.dy).toBeCloseTo(-80, 6)
    // Panned past the image: kept inside it.
    const c = cropFromView({ ...img, zoom: 1, dx: 50, dy: -9999 })
    expect(c.x).toBe(0)
    expect(c.y * 1200 + c.w * 1600).toBeCloseTo(1200, 6)
  })
})

describe('spanLabel', () => {
  test('one month, months of one year, or across years, in Nairobi time', () => {
    expect(spanLabel('2026-11-02T08:00:00Z', '2026-11-20T08:00:00Z')).toBe('Nov 2026')
    expect(spanLabel('2026-01-05T08:00:00Z', '2026-12-01T08:00:00Z')).toBe('Jan – Dec 2026')
    expect(spanLabel('2025-12-31T22:30:00Z', '2026-03-01T08:00:00Z')).toBe('Jan – Mar 2026')
    expect(spanLabel('2024-06-01T08:00:00Z', '2026-03-01T08:00:00Z')).toBe('Jun 2024 – Mar 2026')
  })
})

describe('linkResultText', () => {
  test('just linked when nothing went to Google or Immich', () => {
    expect(linkResultText('Amani Test', { fields: {} })).toEqual({ kind: 'ok', text: 'Linked Amani Test to the Google contact' })
  })
  test('names what Google took and what it didn\'t, and the Immich rename', () => {
    expect(linkResultText('Amani Test', { fields: { phone: 'sent', name: 'sent' }, immich: 'renamed' }))
      .toEqual({ kind: 'ok', text: 'Linked Amani Test to the Google contact · updated in Google: phone, name · renamed in Immich' })
    expect(linkResultText('Amani Test', { fields: { phone: 'sent', email: 'conflict', notes: 'failed' }, immich: 'refused' }))
      .toEqual({ kind: 'error', text: 'Linked Amani Test to the Google contact · updated in Google: phone · not sent to Google: email, notes (Send again from the field) · not renamed in Immich' })
  })
})

describe('cropBox', () => {
  test('places the image so the crop fills a square of that size', () => {
    // a 2000×1000 image, crop from x 0.25 (500 px), y 0.1 (100 px), 0.4 wide (800 px)
    expect(cropBox({ x: 0.25, y: 0.1, w: 0.4 }, 2000, 1000, 80)).toEqual({ width: 200, height: 100, left: -50, top: -10 })
  })
})

describe('linkPhotoLabel (M-7)', () => {
  test('names the photo by where it comes from, not always the Immich face', () => {
    expect(linkPhotoLabel('/api/images/immich-person/i1')).toBe('Face from Immich')
    expect(linkPhotoLabel('/api/images/google-contact/c1')).toBe('Contact photo')
    expect(linkPhotoLabel('/api/images/person-face/4-0a1b2c3d4e')).toBe('Photo chosen on People')
  })
})
