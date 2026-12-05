import { isNull } from 'drizzle-orm'
import { z } from 'zod'
import { getDb } from '../../db/client'
import { person } from '../../db/schema'
import { normName } from '../../people/match'
import { liveContacts } from '../../people/store'
import { contactDetail } from '../../people/suggestions'

const Query = z.object({ q: z.string().max(100).default(''), for: z.enum(['add', 'link']).default('add') })

/**
 * Contacts by name, at most 20, from the contacts copy (not deleted). For Add from contacts: those not on the People
 * page, with `total` of them all. For Link to a contact: every one, each saying which visible profile holds it
 * (`blocking`: that profile has its own Immich face, so it can't be taken).
 */
export default defineEventHandler(async (event) => {
  const { q, for: purpose } = await getValidatedQuery(event, Query.parse)
  const db = getDb()
  const visible = await db.select({ id: person.id, name: person.name, r: person.contactResource, immich: person.immichPersonId }).from(person).where(isNull(person.hiddenAt))
  const holder = new Map(visible.filter(p => p.r).map(p => [p.r!, p]))
  const needle = normName(q)
  const pool = (await liveContacts(db)).filter(c => c.displayName && (purpose === 'link' || !holder.has(c.resourceName)))
  const found = pool.filter(c => !needle || normName(c.displayName).includes(needle))
    .sort((a, b) => a.displayName.localeCompare(b.displayName))
    .slice(0, 20)
  const heldBy = (r: string) => {
    const h = holder.get(r)
    return h ? { id: h.id, name: h.name, blocking: Boolean(h.immich) } : null
  }
  return {
    contacts: found.map(c => ({ resourceName: c.resourceName, name: c.displayName, detail: contactDetail(c), ...(purpose === 'link' ? { heldBy: heldBy(c.resourceName) } : {}) })),
    total: pool.length,
  }
})
