/** Names compared the way people read them: case, accents and spacing ignored (spec §7). */
export function normName(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

export type MatchContact = { resourceName: string; displayName: string; nicknames: string[] }

/**
 * Contacts that may be the person called `name`. `exact`: the same name. `near`: one of their nicknames, or the same
 * first name when either name is a single word ("Amani" ↔ "Amani Test"). Only an exact, unique match links by
 * itself; near and ambiguous ones become suggestions.
 */
export function matchCandidates(name: string, contacts: MatchContact[]): { exact: string[]; near: string[] } {
  const n = normName(name)
  const exact: string[] = []
  const near: string[] = []
  if (!n) return { exact, near }
  const words = n.split(' ')
  for (const c of contacts) {
    const d = normName(c.displayName)
    if (!d) continue
    if (d === n) { exact.push(c.resourceName); continue }
    const dWords = d.split(' ')
    const nick = c.nicknames.some(k => normName(k) === n)
    const firstOnly = (words.length === 1 || dWords.length === 1) && words[0] === dWords[0]
    if (nick || firstOnly) near.push(c.resourceName)
  }
  return { exact, near }
}
