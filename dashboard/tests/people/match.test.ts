import { matchCandidates, normName } from '../../server/people/match'

test('normName ignores case, accents and spacing', () => {
  expect(normName('  José  Pérez')).toBe('jose perez')
  expect(normName('AMANI\tTest ')).toBe('amani test')
  expect(normName('Zoë')).toBe('zoe')
})

test('exact and near candidates', () => {
  const contacts = [
    { resourceName: 'people/1', displayName: 'Amani Test', nicknames: [] },
    { resourceName: 'people/2', displayName: 'Baraka Sample', nicknames: ['Bazz'] },
    { resourceName: 'people/3', displayName: 'Chiku', nicknames: [] },
    { resourceName: 'people/4', displayName: 'Amani Other', nicknames: [] },
  ]
  expect(matchCandidates('amani  TEST', contacts)).toEqual({ exact: ['people/1'], near: [] })
  // A nickname is near, not exact.
  expect(matchCandidates('Bazz', contacts)).toEqual({ exact: [], near: ['people/2'] })
  // First name only (either side one word) is near.
  expect(matchCandidates('Amani', contacts)).toEqual({ exact: [], near: ['people/1', 'people/4'] })
  expect(matchCandidates('Chiku Doe', contacts)).toEqual({ exact: [], near: ['people/3'] })
  // Two full names that only share the first word are not a match.
  expect(matchCandidates('Baraka Other', contacts)).toEqual({ exact: [], near: [] })
  expect(matchCandidates('', contacts)).toEqual({ exact: [], near: [] })
})
