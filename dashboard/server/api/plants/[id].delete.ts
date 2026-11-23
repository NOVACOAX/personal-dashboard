import { getDb } from '../../db/client'
import { answer } from '../../habits/http'
import { archivePlant } from '../../habits/logs'
import { IdParam } from '../../habits/params'

/** Archives a plant; its waterings stay in the history. */
export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, IdParam.parse)
  return answer(() => archivePlant(getDb(), id, new Date()))
})
