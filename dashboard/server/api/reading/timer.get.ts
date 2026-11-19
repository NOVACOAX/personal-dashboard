import { getDb } from '../../db/client'
import { getTimer } from '../../books/timer'

/** The running reading timer with its book's title, or null. */
export default defineEventHandler(() => getTimer(getDb()))
