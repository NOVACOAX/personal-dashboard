import { getDb } from '../../db/client'
import { getTvSettings } from '../../settings/tv'

/** The TV's ADB address and the last check's result. */
export default defineEventHandler(() => getTvSettings(getDb()))
