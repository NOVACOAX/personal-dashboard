import { z } from 'zod'
import { getDb } from '../../db/client'
import { normName } from '../../people/match'
import { ME_KEY, birthdaysAll, facesAll, lastSeenAll, photosAll } from '../../people/profile'
import { listPeople } from '../../people/store'
import { getSetting } from '../../settings/store'

const Query = z.object({ sort: z.enum(['seen', 'az', 'photos']).default('seen'), q: z.string().max(100).default('') })

/**
 * The People page: every profile not removed, by last seen (nulls last), A–Z or most photos together, optionally
 * filtered by name; each row with its photos together, effective birthday and whether it's you.
 */
export default defineEventHandler(async (event) => {
  const { sort, q } = await getValidatedQuery(event, Query.parse)
  const db = getDb()
  const needle = normName(q)
  const people = (await listPeople(db)).filter(p => !needle || normName(p.name).includes(needle))
  const [seen, faces, photos, birthdays, me] = await Promise.all([
    lastSeenAll(db, people, new Date()), facesAll(db, people), photosAll(db, people), birthdaysAll(db, people), getSetting<number>(db, ME_KEY),
  ])
  const rows = people.map(p => ({
    id: p.id, name: p.name, relation: p.relationToMe, hasFace: faces.get(p.id) ?? false, lastSeenAt: seen.get(p.id) ?? null,
    photos: photos.get(p.id) ?? 0, birthday: birthdays.get(p.id) ?? null, isMe: me === p.id,
  }))
  const byName = (a: typeof rows[number], b: typeof rows[number]) => a.name.localeCompare(b.name)
  rows.sort(sort === 'az' ? byName
    : sort === 'photos' ? (a, b) => b.photos - a.photos || byName(a, b)
    : (a, b) => (b.lastSeenAt ?? '').localeCompare(a.lastSeenAt ?? '') || byName(a, b))
  return { people: rows }
})
