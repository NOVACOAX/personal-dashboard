import { getDb } from '../../db/client'
import { answer, todayOr } from '../../habits/http'
import { listPlants } from '../../habits/logs'
import { TodayQuery } from '../../habits/params'

export default defineEventHandler(async (event) => {
  const { date } = await getValidatedQuery(event, TodayQuery.parse)
  return answer(() => listPlants(getDb(), todayOr(date)))
})
