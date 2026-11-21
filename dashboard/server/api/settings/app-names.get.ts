import { getDb } from '../../db/client'
import { listAppNames } from '../../settings/appNames'

/** Apps seen in the last 30 days with their names (App Store, hand-set), unnamed first. */
export default defineEventHandler(() => listAppNames(getDb()))
