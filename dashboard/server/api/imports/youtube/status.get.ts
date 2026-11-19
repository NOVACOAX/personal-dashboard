import { getDb } from '../../../db/client'
import { getSetting } from '../../../settings/store'

/** Progress of the latest YouTube Takeout import (Settings polls this). */
export default defineEventHandler(async () => (await getSetting(getDb(), 'youtube.import')) ?? { state: 'none' })
