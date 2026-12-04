import type { H3Event } from 'h3'

/** The `:id` of a /api/persons route, or a 400. */
export function personIdOf(event: H3Event): number {
  const raw = getRouterParam(event, 'id') ?? ''
  const id = Number(raw)
  if (!/^\d{1,9}$/.test(raw) || !id) throw createError({ statusCode: 400, statusMessage: 'Bad person id' })
  return id
}
