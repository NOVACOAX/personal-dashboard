import { getDb } from '../../../db/client'
import { answer, todayOr } from '../../../habits/http'
import { changeGoal } from '../../../habits/manage'
import { GoalBody, IdParam } from '../../../habits/params'

/** A new goal from today on; earlier days keep theirs. */
export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, IdParam.parse)
  const body = await readValidatedBody(event, GoalBody.parse)
  return answer(() => changeGoal(getDb(), id, body, todayOr()))
})
