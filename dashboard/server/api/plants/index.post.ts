import { getDb } from '../../db/client'
import { answer, todayOr } from '../../habits/http'
import { createPlant } from '../../habits/logs'
import { NewPlant } from '../../habits/params'

/** Adds a plant (due the day it's added); replay-safe by `clientId`. */
export default defineEventHandler(async (event) => {
  const body = await readValidatedBody(event, NewPlant.parse)
  return answer(() => createPlant(getDb(), body, todayOr()))
})
