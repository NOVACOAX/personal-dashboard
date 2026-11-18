import { getDb } from '../../db/client'
import { DoomSettingsSchema } from '../../insights/doom'
import { setSetting } from '../../settings/store'

export default defineEventHandler(async (event) => {
  const { list, limitMin } = await readValidatedBody(event, DoomSettingsSchema.parse)
  const db = getDb()
  await setSetting(db, 'screentime.doomList', list)
  await setSetting(db, 'screentime.doomLimitMin', limitMin)
  return { list, limitMin }
})
