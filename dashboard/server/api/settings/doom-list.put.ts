import { getDb } from '../../db/client'
import { DoomSettingsSchema, getDoomSettings } from '../../insights/doom'
import { setSetting } from '../../settings/store'
import { doomLimitChanged } from '../../habits/manage'
import { ensureBuiltins } from '../../habits/store'
import { todayOr } from '../../habits/http'

export default defineEventHandler(async (event) => {
  const { list, limitMin } = await readValidatedBody(event, DoomSettingsSchema.parse)
  const db = getDb()
  await ensureBuiltins(db)
  const before = (await getDoomSettings(db)).limitMin
  await setSetting(db, 'screentime.doomList', list)
  await setSetting(db, 'screentime.doomLimitMin', limitMin)
  // The doom-scrolling habit's goal is this limit: a change counts from today, earlier days keep theirs.
  if (limitMin !== before) await doomLimitChanged(db, limitMin, todayOr())
  return { list, limitMin }
})
