export type RelationType = 'partner' | 'parent' | 'sibling' | 'family' | 'friend' | 'colleague'

/**
 * Words for each side of a relation (spec §9). `a` is what A is to B. Gendered lists are [feminine, masculine,
 * neutral]; for other family the neutral word is the last.
 */
export const RELATION_WORDS: { type: RelationType; a: string[]; b: string[] }[] = [
  { type: 'partner', a: ['wife', 'husband', 'partner'], b: ['wife', 'husband', 'partner'] },
  { type: 'parent', a: ['mother', 'father', 'parent'], b: ['daughter', 'son', 'child'] },
  { type: 'sibling', a: ['sister', 'brother', 'sibling'], b: ['sister', 'brother', 'sibling'] },
  { type: 'family', a: ['cousin', 'aunt', 'uncle', 'niece', 'nephew', 'grandmother', 'grandfather', 'grandchild', 'relative'], b: ['cousin', 'aunt', 'uncle', 'niece', 'nephew', 'grandmother', 'grandfather', 'grandchild', 'relative'] },
  { type: 'friend', a: ['friend'], b: ['friend'] },
  { type: 'colleague', a: ['colleague'], b: ['colleague'] },
]

/** Suggestions for how someone relates to the dashboard's owner; any other word can be typed. */
export const ME_WORDS = ['partner', 'mother', 'father', 'sister', 'brother', 'daughter', 'son', 'cousin', 'aunt', 'uncle', 'grandparent', 'friend', 'colleague', 'neighbour']

const GENDERED: RelationType[] = ['partner', 'parent', 'sibling']

/** The word to start with for one side, from Google's gender when known (no gender is stored on the profile). */
export function prefillWord(type: RelationType, side: 'a' | 'b', gender?: string): string {
  const words = RELATION_WORDS.find(r => r.type === type)![side]
  if (!GENDERED.includes(type)) return words[words.length - 1]
  const g = gender?.toLowerCase()
  return g === 'female' ? words[0] : g === 'male' ? words[1] : words[2]
}

/** Google relation types → (type, whether the named person is the A side of the pair). */
const GOOGLE_TYPES: Record<string, [RelationType, 'a' | 'b']> = {
  spouse: ['partner', 'a'], partner: ['partner', 'a'], domesticpartner: ['partner', 'a'], wife: ['partner', 'a'], husband: ['partner', 'a'],
  mother: ['parent', 'a'], father: ['parent', 'a'], parent: ['parent', 'a'],
  child: ['parent', 'b'], son: ['parent', 'b'], daughter: ['parent', 'b'],
  sister: ['sibling', 'a'], brother: ['sibling', 'a'], sibling: ['sibling', 'a'],
  friend: ['friend', 'a'],
  manager: ['colleague', 'a'], assistant: ['colleague', 'a'], colleague: ['colleague', 'a'],
}
const IMPLIED: Record<string, string> = { mother: 'female', father: 'male', sister: 'female', brother: 'male', son: 'male', daughter: 'female', wife: 'female', husband: 'male' }

/**
 * A Google relation on a contact ("spouse: John Doe": John is the contact's spouse) as a suggestion. `aWord`: what
 * the named person is to the contact (by `targetGender`); `bWord`: what the contact is to them (by `ownGender`).
 * Unknown types are other family.
 */
export function googleRelationSuggestion(
  rel: { person: string; type: string },
  targetGender?: string,
  ownGender?: string,
): { type: RelationType; aWord: string; bWord: string } | null {
  if (!rel.person?.trim()) return null
  const key = (rel.type ?? '').toLowerCase().replace(/[^a-z]/g, '')
  const hit = GOOGLE_TYPES[key]
  if (!hit) return { type: 'family', aWord: 'relative', bWord: 'relative' }
  const [type, targetSide] = hit
  const tg = IMPLIED[key] ?? targetGender
  const ownSide = targetSide === 'a' ? 'b' : 'a'
  return { type, aWord: prefillWord(type, targetSide, tg), bWord: prefillWord(type, ownSide, ownGender) }
}
