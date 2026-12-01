import { z } from 'zod'
import { getDb } from '../../db/client'
import { setPausedToday } from '../../reminders/settings'

const Body = z.object({ paused: z.boolean() })

/** "Pause all for today": no reminder is sent until tomorrow (Nairobi). */
export default defineEventHandler(async (event) => {
  const { paused } = await readValidatedBody(event, Body.parse)
  await setPausedToday(getDb(), new Date(), paused)
  return { paused }
})
