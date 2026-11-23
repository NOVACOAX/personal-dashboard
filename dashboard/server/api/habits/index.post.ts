import { getDb } from '../../db/client'
import { answer, todayOr } from '../../habits/http'
import { createHabit } from '../../habits/manage'
import { NewHabit } from '../../habits/params'
import { ensureBuiltins } from '../../habits/store'

/** Adds an own habit (replay-safe by `clientId`). */
export default defineEventHandler(async (event) => {
  const body = await readValidatedBody(event, NewHabit.parse)
  const db = getDb()
  await ensureBuiltins(db)
  return answer(() => createHabit(db, body, todayOr()))
})
