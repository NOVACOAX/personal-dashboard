import { GOOGLE_FIELD, SEND_DEFAULTS, effectiveField, fromContact, toContact } from '../../server/people/fields'
import type { GContact } from '../../server/sources/google/contacts'

const contact = (over: Partial<GContact> = {}): GContact => ({
  resourceName: 'people/c1', etag: 'e1',
  names: [{ displayName: 'Amani Test' }],
  phoneNumbers: [{ value: '+254 700 000 001', type: 'mobile' }],
  emailAddresses: [{ value: 'amani@example.com', type: 'home' }],
  addresses: [{ formattedValue: '1 Example Road\nNairobi', city: 'Nairobi', type: 'home' }],
  birthdays: [{ date: { month: 3, day: 12 } }, { text: '12 Mar' }],
  biographies: [{ value: 'Met at school', contentType: 'TEXT_PLAIN' }],
  ...over,
})

test('defaults: phone, email, address, birthday and notes go to Contacts; name and photo stay here', () => {
  expect(SEND_DEFAULTS).toEqual({ name: false, phone: true, email: true, address: true, birthday: true, notes: true, photo: false })
  expect(GOOGLE_FIELD).toEqual({ name: 'names', phone: 'phoneNumbers', email: 'emailAddresses', address: 'addresses', birthday: 'birthdays', notes: 'biographies', photo: 'photos' })
})

test('fromContact reads every field', () => {
  expect(fromContact(contact())).toEqual({
    name: 'Amani Test',
    phone: [{ value: '+254 700 000 001', type: 'mobile' }],
    email: [{ value: 'amani@example.com', type: 'home' }],
    address: [{ formatted: '1 Example Road\nNairobi', type: 'home' }],
    birthday: { month: 3, day: 12 },
    notes: 'Met at school',
    photo: null,
  })
  expect(fromContact({ resourceName: 'people/x', etag: 'e' })).toMatchObject({ phone: [], email: [], address: [], birthday: null, notes: '' })
  expect(fromContact(contact({ birthdays: [{ date: { year: 1990, month: 3, day: 12 } }] })).birthday).toEqual({ year: 1990, month: 3, day: 12 })
})

test('an override wins and is marked; a Google change since shows as contactSays', () => {
  const base = [{ value: '+254 700 000 001' }]
  const now = [{ value: '+254 700 000 002' }]
  const mine = [{ value: '+254 700 000 003' }]
  expect(effectiveField('phone', now, { value: mine, editedAt: '2026-12-01T10:00:00Z', base, state: 'local' }))
    .toEqual({ value: mine, mark: 'edited-here', contactSays: now })
  expect(effectiveField('phone', base, { value: mine, editedAt: '2026-12-01T10:00:00Z', base, state: 'unsent' }))
    .toEqual({ value: mine, mark: 'not-sent', contactSays: null })
})

test('no override follows the contact', () => {
  expect(effectiveField('notes', 'hello', undefined)).toEqual({ value: 'hello', mark: null, contactSays: null })
})

test('toContact(phone) builds only phoneNumbers', () => {
  expect(toContact('phone', [{ value: '+254 700 000 009', type: 'mobile' }])).toEqual({ phoneNumbers: [{ value: '+254 700 000 009', type: 'mobile' }] })
  expect(toContact('email', [{ value: 'a@example.com' }])).toEqual({ emailAddresses: [{ value: 'a@example.com' }] })
  expect(toContact('address', [{ formatted: '2 Example Lane', type: 'work' }])).toEqual({ addresses: [{ formattedValue: '2 Example Lane', type: 'work' }] })
  expect(toContact('birthday', { month: 3, day: 12 })).toEqual({ birthdays: [{ date: { month: 3, day: 12 } }] })
  expect(toContact('birthday', null)).toEqual({ birthdays: [] })
  expect(toContact('notes', 'New note')).toEqual({ biographies: [{ value: 'New note', contentType: 'TEXT_PLAIN' }] })
  expect(toContact('notes', '')).toEqual({ biographies: [] })
  expect(toContact('name', 'Amani W. Test')).toEqual({ names: [{ unstructuredName: 'Amani W. Test' }] })
})
