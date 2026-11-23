import { ReadingError } from '../books/timer'
import { localDate } from '../lib/dates'
import { HabitError } from './logs'

/** The server's local day, or the day the phone asked for. */
export const todayOr = (date?: string) => date ?? localDate(new Date())

/** Runs a habits action, answering a refused one with its status and message. */
export async function answer<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    if (err instanceof HabitError || err instanceof ReadingError) throw createError({ statusCode: err.status, statusMessage: err.message })
    throw err
  }
}
