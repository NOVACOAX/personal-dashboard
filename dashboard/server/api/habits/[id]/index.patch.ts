import { getDb } from '../../../db/client'
import { answer, todayOr } from '../../../habits/http'
import { updateHabit } from '../../../habits/manage'
import { HabitPatch, IdParam } from '../../../habits/params'

/** Renames, re-icons, re-orders a habit, or changes an own habit's schedule. */
export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, IdParam.parse)
  const body = await readValidatedBody(event, HabitPatch.parse)
  return answer(() => updateHabit(getDb(), id, body, todayOr()))
})
