import { isNull } from 'drizzle-orm'
import { z } from 'zod'
import { getDb } from '../../db/client'
import { person } from '../../db/schema'
import { normName } from '../../people/match'
import { liveContacts } from '../../people/store'
import { contactDetail } from '../../people/suggestions'

const Query = z.object({ q: z.string().max(100).default('') })

/** Add from contacts: contacts not deleted and not on the People page, by name, at most 20; `total`: all of them. */
export default defineEventHandler(async (event) => {
  const { q } = await getValidatedQuery(event, Query.parse)
  const db = getDb()
  const taken = new Set((await db.select({ r: person.contactResource }).from(person).where(isNull(person.hiddenAt))).map(p => p.r))
  const needle = normName(q)
  const addable = (await liveContacts(db)).filter(c => !taken.has(c.resourceName) && c.displayName)
  const found = addable.filter(c => !needle || normName(c.displayName).includes(needle))
    .sort((a, b) => a.displayName.localeCompare(b.displayName))
    .slice(0, 20)
  return { contacts: found.map(c => ({ resourceName: c.resourceName, name: c.displayName, detail: contactDetail(c) })), total: addable.length }
})
