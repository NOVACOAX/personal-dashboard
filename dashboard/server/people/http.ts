import type { H3Event } from 'h3'
import { type Deps, PeopleError } from './edit'
import { FIELD_KEYS, type FieldKey } from './fields'

/** The `:id` of a /api/persons route, or a 400. */
export function personIdOf(event: H3Event): number {
  const raw = getRouterParam(event, 'id') ?? ''
  const id = Number(raw)
  if (!/^\d{1,9}$/.test(raw) || !id) throw createError({ statusCode: 400, statusMessage: 'Bad person id' })
  return id
}

/** Runs a people action, answering a refused one with its status and message. */
export async function answerPeople<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    if (err instanceof PeopleError) throw createError({ statusCode: err.status, statusMessage: err.message })
    throw err
  }
}

/** Real network and clock for a route. */
export const routeDeps = (): Deps => ({ fetch: globalThis.fetch, now: () => new Date() })

/** The `:field` of a resend/use-contacts route, or a 400. */
export function fieldOf(event: H3Event): FieldKey {
  const f = getRouterParam(event, 'field') ?? ''
  if (!(FIELD_KEYS as string[]).includes(f)) throw createError({ statusCode: 400, statusMessage: 'Unknown field' })
  return f as FieldKey
}
