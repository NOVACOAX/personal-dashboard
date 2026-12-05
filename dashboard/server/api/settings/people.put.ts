import { z } from 'zod'
import { getDb } from '../../db/client'
import { FIELD_KEYS, type FieldKey } from '../../people/fields'
import { SEND_DEFAULTS_KEY } from '../../people/edit'
import { ME_KEY } from '../../people/profile'
import { peopleSettings } from '../../people/settings'
import { getPerson } from '../../people/store'
import { getSetting, setSetting } from '../../settings/store'

const Body = z.object({
  sendDefaults: z.record(z.string(), z.boolean()).refine(o => Object.keys(o).every(k => (FIELD_KEYS as string[]).includes(k))).optional(),
  me: z.number().int().positive().nullable().optional(),
}).strict()

/** Saves the per-field defaults for "Also update in Contacts", and which profile is you (null: none). */
export default defineEventHandler(async (event) => {
  const r = Body.safeParse(await readBody(event))
  if (!r.success) throw createError({ statusCode: 400, statusMessage: 'Bad settings' })
  const db = getDb()
  if (r.data.me !== undefined) {
    const p = r.data.me === null ? null : await getPerson(db, r.data.me)
    if (r.data.me !== null && (!p || p.hiddenAt)) throw createError({ statusCode: 400, statusMessage: 'No such person' })
    await setSetting(db, ME_KEY, r.data.me)
  }
  if (r.data.sendDefaults) {
    const saved = await getSetting<Partial<Record<FieldKey, boolean>>>(db, SEND_DEFAULTS_KEY) ?? {}
    await setSetting(db, SEND_DEFAULTS_KEY, { ...saved, ...r.data.sendDefaults })
  }
  return peopleSettings(db)
})
