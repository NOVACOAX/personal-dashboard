import { getDb } from '../../db/client'
import { answer, todayOr } from '../../habits/http'
import { updatePlant } from '../../habits/logs'
import { IdParam, PlantPatch } from '../../habits/params'

export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, IdParam.parse)
  const body = await readValidatedBody(event, PlantPatch.parse)
  return answer(() => updatePlant(getDb(), id, body, todayOr()))
})
