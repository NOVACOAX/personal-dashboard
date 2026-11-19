import { getDb } from '../../db/client'
import { buildContinue } from '../../insights/watching'

/** Up to six things to pick up again, newest first, with "next up" episodes from Jellyfin. */
export default defineEventHandler(() => buildContinue(getDb(), new Date()))
