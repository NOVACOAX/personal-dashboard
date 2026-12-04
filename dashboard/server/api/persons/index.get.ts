import { z } from 'zod'
import { getDb } from '../../db/client'
import { normName } from '../../people/match'
import { facesAll, lastSeenAll } from '../../people/profile'
import { listPeople } from '../../people/store'

const Query = z.object({ sort: z.enum(['seen', 'az']).default('seen'), q: z.string().max(100).default('') })

/** The People page: every profile not removed, by last seen (nulls last) or A–Z, optionally filtered by name. */
export default defineEventHandler(async (event) => {
  const { sort, q } = await getValidatedQuery(event, Query.parse)
  const db = getDb()
  const needle = normName(q)
  const people = (await listPeople(db)).filter(p => !needle || normName(p.name).includes(needle))
  const [seen, faces] = await Promise.all([lastSeenAll(db, people, new Date()), facesAll(db, people)])
  const rows = people.map(p => ({ id: p.id, name: p.name, relation: p.relationToMe, hasFace: faces.get(p.id) ?? false, lastSeenAt: seen.get(p.id) ?? null }))
  const byName = (a: typeof rows[number], b: typeof rows[number]) => a.name.localeCompare(b.name)
  rows.sort(sort === 'az' ? byName : (a, b) => (b.lastSeenAt ?? '').localeCompare(a.lastSeenAt ?? '') || byName(a, b))
  return { people: rows }
})
