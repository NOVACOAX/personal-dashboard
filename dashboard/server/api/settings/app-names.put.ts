import { getDb } from '../../db/client'
import { AppNameBody, listAppNames, saveAppName } from '../../settings/appNames'

/** Body { id, name }: name 1–80 characters, or null to clear the hand-set name. */
export default defineEventHandler(async (event) => {
  const { id, name } = await readValidatedBody(event, AppNameBody.parse)
  const db = getDb()
  await saveAppName(db, id, name)
  return listAppNames(db)
})
