import { sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { person, personRelation } from '../db/schema'
import { queryRows } from '../lib/sql'
import { getSetting } from '../settings/store'
import { matchCandidates, normName } from './match'
import { toMatch } from './reconcile'
import { googleRelationSuggestion, type RelationType } from '../../shared/relations'
import { type ContactRow, immichPeople, isNamed, liveContacts } from './store'

export type LinkSuggestion = {
  key: string; kind: 'link'; text: string
  personId: number; personName: string; resourceName: string; contactName: string; contactDetail: string
  /** The two names differ: accepting needs a choice of which to keep (spec §7). */
  names: { immich: string; contact: string } | null
}
export type RelationSuggestion = {
  key: string; kind: 'relation'; text: string
  aId: number; aName: string; bId: number; bName: string; type: RelationType; aWord: string; bWord: string
}
export type Suggestion = LinkSuggestion | RelationSuggestion

export const DISMISSED = 'people.dismissed'
const MAX_LINKS = 50

export const contactDetail = (c: ContactRow) => c.data.phoneNumbers?.find(p => p.value)?.value ?? c.data.emailAddresses?.find(e => e.value)?.value ?? ''
const genderOf = (c: ContactRow | undefined) => c?.data.genders?.find(g => g.value)?.value

/**
 * Things to confirm on the People page (spec §7, §9): links the auto-link left alone (a near match, or more than one
 * candidate), and Google's own relations on a contact that name another profile. Dismissed ones never come back.
 */
export async function listSuggestions(db: Db): Promise<Suggestion[]> {
  const dismissed = new Set(await getSetting<string[]>(db, DISMISSED) ?? [])
  const all = await db.select().from(person)
  const live = all.filter(p => !p.hiddenAt)
  const contacts = await liveContacts(db)
  const contactBy = new Map(contacts.map(c => [c.resourceName, c]))
  const immichName = new Map((await immichPeople(db)).filter(isNamed).map(p => [p.id, p.name.trim()]))
  const out: Suggestion[] = []

  // Links.
  const owner = new Map(all.filter(p => p.contactResource).map(p => [p.contactResource!, p]))
  const candidates = contacts.filter((c) => {
    const o = owner.get(c.resourceName)
    return !o || (!o.immichPersonId && !o.hiddenAt)
  }).map(toMatch)
  const unlinked = live.filter(p => p.immichPersonId && !p.contactResource)
  const exactOf = new Map(unlinked.map(p => [p.id, matchCandidates(immichName.get(p.immichPersonId!) || p.name, candidates)]))
  const claims = new Map<string, number>()
  for (const m of exactOf.values()) for (const r of m.exact) claims.set(r, (claims.get(r) ?? 0) + 1)
  for (const p of unlinked) {
    const m = exactOf.get(p.id)!
    // A unique exact match is the auto-link's (it runs at each sync).
    const auto = m.exact.length === 1 && claims.get(m.exact[0]) === 1
    for (const r of (auto ? m.near : [...m.exact, ...m.near]).filter(r => !(p.notContacts ?? []).includes(r))) {
      const c = contactBy.get(r)!
      const iName = immichName.get(p.immichPersonId!) || p.name
      out.push({
        key: `link:${p.id}:${r}`, kind: 'link', text: `Is ${p.name} the contact ${c.displayName}?`,
        personId: p.id, personName: p.name, resourceName: r, contactName: c.displayName, contactDetail: contactDetail(c),
        // A name edited here is kept whatever is linked, so there's no name to choose.
        names: p.nameEdited || normName(iName) === normName(c.displayName) ? null : { immich: iName, contact: c.displayName },
      })
    }
  }

  // Relations from Google, between two profiles with none yet.
  const rels = await db.select({ a: personRelation.aId, b: personRelation.bId }).from(personRelation)
  const pair = (x: number, y: number) => x < y ? `${x}:${y}` : `${y}:${x}`
  const related = new Set(rels.map(r => pair(r.a, r.b)))
  const byName = new Map<string, typeof live>()
  for (const p of live) byName.set(normName(p.name), [...byName.get(normName(p.name)) ?? [], p])
  for (const b of live) {
    const c = b.contactResource ? contactBy.get(b.contactResource) : undefined
    for (const rel of c?.data.relations ?? []) {
      const targets = (byName.get(normName(rel.person ?? '')) ?? []).filter(t => t.id !== b.id)
      if (targets.length !== 1) continue
      const a = targets[0]
      if (related.has(pair(a.id, b.id))) continue
      const s = googleRelationSuggestion({ person: rel.person, type: rel.type ?? '' }, genderOf(a.contactResource ? contactBy.get(a.contactResource) : undefined), genderOf(c))
      if (!s) continue
      related.add(pair(a.id, b.id))
      out.push({
        key: `rel:${a.id}:${b.id}:${s.type}`, kind: 'relation', text: `${a.name} is ${b.name}'s ${s.aWord}`,
        aId: a.id, aName: a.name, bId: b.id, bName: b.name, type: s.type, aWord: s.aWord, bWord: s.bWord,
      })
    }
  }

  const links = out.filter(s => s.kind === 'link' && !dismissed.has(s.key)).slice(0, MAX_LINKS)
  return [...links, ...out.filter(s => s.kind === 'relation' && !dismissed.has(s.key))]
}

/** Unnamed, not hidden Immich face groups with at least 5 photos and no profile, largest first (spec §7). */
export async function facesToName(db: Db, minPhotos = 5, max = 30): Promise<{ immichId: string; photos: number }[]> {
  const held = new Set((await db.select({ id: person.immichPersonId }).from(person)).map(p => p.id).filter(Boolean))
  const unnamed = new Set((await immichPeople(db)).filter(p => !isNamed(p) && !p.isHidden && !held.has(p.id)).map(p => p.id))
  if (!unnamed.size) return []
  const counts = await queryRows<{ pid: string; n: number }>(db, sql`
    select pid, count(*)::int as n from event, jsonb_array_elements_text(data->'personIds') as pid
    where source = 'immich' and jsonb_typeof(data->'personIds') = 'array' group by pid having count(*) >= ${minPhotos}`)
  return counts.filter(c => unnamed.has(c.pid)).sort((a, b) => b.n - a.n || a.pid.localeCompare(b.pid)).slice(0, max)
    .map(c => ({ immichId: c.pid, photos: c.n }))
}
