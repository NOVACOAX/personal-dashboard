import { getDb } from '../../../db/client'
import { answer } from '../../../habits/http'
import { archiveHabit } from '../../../habits/manage'
import { IdParam } from '../../../habits/params'

/** Archives an own habit; built-ins answer 400. */
export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, IdParam.parse)
  return answer(() => archiveHabit(getDb(), id, new Date()))
})
