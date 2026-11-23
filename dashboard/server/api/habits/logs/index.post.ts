import { getDb } from '../../../db/client'
import { answer } from '../../../habits/http'
import { addLog } from '../../../habits/logs'
import { LogBody } from '../../../habits/params'
import { ensureBuiltins } from '../../../habits/store'

/** One tap from the phone (a glass, plants watered, an own habit ticked), stored once per `clientId`. */
export default defineEventHandler(async (event) => {
  const body = await readValidatedBody(event, LogBody.parse)
  const db = getDb()
  await ensureBuiltins(db)
  return answer(() => addLog(db, body))
})
