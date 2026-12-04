import { ME_WORDS, RELATION_WORDS, googleRelationSuggestion, prefillWord } from '../../server/people/relations'

test('prefill by gender and neutral otherwise', () => {
  expect(prefillWord('parent', 'a', 'female')).toBe('mother')
  expect(prefillWord('parent', 'a', 'male')).toBe('father')
  expect(prefillWord('parent', 'a')).toBe('parent')
  expect(prefillWord('parent', 'b', 'female')).toBe('daughter')
  expect(prefillWord('parent', 'b', 'other')).toBe('child')
  expect(prefillWord('partner', 'b', 'male')).toBe('husband')
  expect(prefillWord('sibling', 'a', 'female')).toBe('sister')
  expect(prefillWord('family', 'a', 'female')).toBe('relative')
  expect(prefillWord('friend', 'b', 'male')).toBe('friend')
  expect(prefillWord('colleague', 'a')).toBe('colleague')
})

test('the word lists', () => {
  expect(RELATION_WORDS.map(r => r.type)).toEqual(['partner', 'parent', 'sibling', 'family', 'friend', 'colleague'])
  expect(RELATION_WORDS.find(r => r.type === 'family')!.a).toContain('grandmother')
  expect(ME_WORDS).toEqual(['partner', 'mother', 'father', 'sister', 'brother', 'daughter', 'son', 'cousin', 'aunt', 'uncle', 'grandparent', 'friend', 'colleague', 'neighbour'])
})

test('Google spouse on a female contact suggests wife/husband or partner by the other\'s gender', () => {
  // aWord: what the named person is to the contact; bWord: what the contact is to them.
  expect(googleRelationSuggestion({ person: 'John Doe', type: 'spouse' }, 'male', 'female')).toEqual({ type: 'partner', aWord: 'husband', bWord: 'wife' })
  expect(googleRelationSuggestion({ person: 'Sam Doe', type: 'spouse' }, undefined, 'female')).toEqual({ type: 'partner', aWord: 'partner', bWord: 'wife' })
})

test('Google parent and child types point the right way', () => {
  expect(googleRelationSuggestion({ person: 'Mary', type: 'mother' }, undefined, 'female')).toEqual({ type: 'parent', aWord: 'mother', bWord: 'daughter' })
  expect(googleRelationSuggestion({ person: 'Tom', type: 'child' }, 'male', 'female')).toEqual({ type: 'parent', aWord: 'son', bWord: 'mother' })
  expect(googleRelationSuggestion({ person: 'Ann', type: 'sister' }, undefined, 'male')).toEqual({ type: 'sibling', aWord: 'sister', bWord: 'brother' })
  expect(googleRelationSuggestion({ person: 'Ann', type: 'friend' })).toEqual({ type: 'friend', aWord: 'friend', bWord: 'friend' })
  expect(googleRelationSuggestion({ person: 'Ann', type: 'manager' })).toEqual({ type: 'colleague', aWord: 'colleague', bWord: 'colleague' })
  expect(googleRelationSuggestion({ person: 'Ann', type: 'godmother' })).toEqual({ type: 'family', aWord: 'relative', bWord: 'relative' })
  expect(googleRelationSuggestion({ person: '', type: 'spouse' })).toBeNull()
})
