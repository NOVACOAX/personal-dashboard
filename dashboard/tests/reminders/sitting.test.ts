import { type Signals, type Span, activeKinds, lastUse, sittingSpell } from '../../server/reminders/presence'

const T = (hm: string) => new Date(`2026-12-01T${hm}:00+03:00`)
const span = (kind: Span['kind'], s: string, e: string): Span => ({ kind, start: T(s), end: T(e) })
const sig = (o: Partial<Signals>): Signals => ({ use: [], stepMinutes: [], stepsKnownUntil: {}, moves: [], macVideo: false, ...o })
const NOW = T('14:00')

test('55 min of Mac use → minutes 55, confirmed', () => {
  expect(sittingSpell(sig({ use: [span('mac', '13:05', '14:00')] }), NOW)).toEqual({ since: T('13:05'), minutes: 55, confirmed: true })
})

test('60 steps in 4 min at 13:30 restarts the spell at 13:34', () => {
  const steps = ['13:30', '13:31', '13:32', '13:33'].map(m => ({ at: T(m), steps: 15 }))
  const s = sittingSpell(sig({ use: [span('mac', '12:00', '14:00')], stepMinutes: steps }), NOW)!
  expect(s.since).toEqual(T('13:34'))
  expect(s.minutes).toBe(26)
})

test('a few steps are not a walk', () => {
  const steps = ['13:30', '13:31'].map(m => ({ at: T(m), steps: 20 }))
  expect(sittingSpell(sig({ use: [span('mac', '13:00', '14:00')], stepMinutes: steps }), NOW)!.since).toEqual(T('13:00'))
})

test('a move restarts it', () => {
  expect(sittingSpell(sig({ use: [span('mac', '12:00', '14:00')], moves: [T('13:20')] }), NOW)!.since).toEqual(T('13:20'))
})

test('an 11 min gap restarts it, a 9 min gap doesn\'t', () => {
  const eleven = sittingSpell(sig({ use: [span('mac', '12:00', '13:00'), span('iphone', '13:11', '14:00')], stepsKnownUntil: { iphone: T('14:00') } }), NOW)!
  expect(eleven.since).toEqual(T('13:11'))
  const nine = sittingSpell(sig({ use: [span('mac', '12:00', '13:00'), span('mac', '13:09', '14:00')] }), NOW)!
  expect(nine.since).toEqual(T('12:00'))
})

test('overlapping spans on different kinds close a gap', () => {
  const s = sittingSpell(sig({ use: [span('mac', '12:00', '12:40'), span('tv', '12:30', '13:30'), span('mac', '13:35', '14:00')] }), NOW)!
  expect(s.since).toEqual(T('12:00'))
})

test('TV playing counts as sitting', () => {
  expect(sittingSpell(sig({ use: [span('tv', '13:00', '14:00')] }), NOW)).toEqual({ since: T('13:00'), minutes: 60, confirmed: true })
})

test('(RF 1) Android use 13:00–14:00 with stepsKnownUntil 12:55 → confirmed false', () => {
  const s = sittingSpell(sig({ use: [span('android', '13:00', '14:00')], stepsKnownUntil: { android: T('12:55') } }), NOW)!
  expect(s.minutes).toBe(60)
  expect(s.confirmed).toBe(false)
})

test('the same with stepsKnownUntil 13:58 → confirmed true', () => {
  expect(sittingSpell(sig({ use: [span('android', '13:00', '14:00')], stepsKnownUntil: { android: T('13:58') } }), NOW)!.confirmed).toBe(true)
})

test('a phone with no step data at all → confirmed false', () => {
  expect(sittingSpell(sig({ use: [span('iphone', '13:00', '14:00')] }), NOW)!.confirmed).toBe(false)
})

test('a stale phone before the spell does not matter', () => {
  const s = sittingSpell(sig({ use: [span('android', '11:00', '11:30'), span('mac', '13:00', '14:00')], stepsKnownUntil: {} }), NOW)!
  expect(s).toEqual({ since: T('13:00'), minutes: 60, confirmed: true })
})

test('(RF 4) nothing used for 46 min → null', () => {
  expect(sittingSpell(sig({ use: [span('mac', '12:00', '13:14')] }), NOW)).toBeNull()
  expect(sittingSpell(sig({}), NOW)).toBeNull()
})

test('idle for 10+ min right now: the spell restarts now', () => {
  expect(sittingSpell(sig({ use: [span('mac', '12:00', '13:45')] }), NOW)).toEqual({ since: NOW, minutes: 0, confirmed: true })
})

test('lastUse and activeKinds', () => {
  const s = sig({ use: [span('mac', '12:00', '13:58'), span('iphone', '13:00', '13:30'), span('iphone', '13:40', '13:50'), span('tv', '13:00', '14:30')] })
  expect(lastUse(s, NOW)).toEqual({ mac: T('13:58'), iphone: T('13:50'), tv: NOW })
  expect(activeKinds(s, NOW).sort()).toEqual(['mac', 'tv'])
})

describe('review fixes', () => {
  test('a phone glance during steady Mac use does not need fresh steps', () => {
    const s = sittingSpell(sig({ use: [span('mac', '13:00', '14:00'), span('iphone', '13:30', '13:32')], stepsKnownUntil: { iphone: T('09:00') } }), NOW)!
    expect(s).toMatchObject({ minutes: 60, confirmed: true })
  })
  test('phone use outside the Mac use still needs fresh steps', () => {
    const s = sittingSpell(sig({ use: [span('mac', '13:00', '13:40'), span('iphone', '13:35', '14:00')], stepsKnownUntil: { iphone: T('09:00') } }), NOW)!
    expect(s.confirmed).toBe(false)
  })
})
