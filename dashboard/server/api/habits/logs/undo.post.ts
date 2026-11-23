import { getDb } from '../../../db/client'
import { answer } from '../../../habits/http'
import { undoLog } from '../../../habits/logs'
import { UndoBody } from '../../../habits/params'

/** Takes a tap back. Never fails for a repeated or unknown target, so a replay can't go wrong. */
export default defineEventHandler(async (event) => {
  const { target } = await readValidatedBody(event, UndoBody.parse)
  return answer(() => undoLog(getDb(), target, new Date()))
})
