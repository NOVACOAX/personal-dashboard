import { z } from 'zod'
import { getDb } from '../../db/client'
import { FIELD_KEYS, type FieldKey } from '../../people/fields'
import { SEND_DEFAULTS_KEY } from '../../people/edit'
import { peopleSettings } from '../../people/settings'
import { getSetting, setSetting } from '../../settings/store'

const Body = z.object({
  sendDefaults: z.record(z.string(), z.boolean()).refine(o => Object.keys(o).every(k => (FIELD_KEYS as string[]).includes(k))),
}).strict()

/** Saves the per-field defaults for "Also update in Contacts". */
export default defineEventHandler(async (event) => {
  const r = Body.safeParse(await readBody(event))
  if (!r.success) throw createError({ statusCode: 400, statusMessage: 'Bad settings' })
  const db = getDb()
  const saved = await getSetting<Partial<Record<FieldKey, boolean>>>(db, SEND_DEFAULTS_KEY) ?? {}
  await setSetting(db, SEND_DEFAULTS_KEY, { ...saved, ...r.data.sendDefaults })
  return peopleSettings(db)
})
