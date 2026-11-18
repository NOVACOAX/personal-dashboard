import { getDb } from '../../db/client'
import { getDoomSettings } from '../../insights/doom'

/** The doom-scrolling apps and sites, and the daily limit (defaults when never saved). */
export default defineEventHandler(() => getDoomSettings(getDb()))
