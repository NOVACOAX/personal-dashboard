import { getDb } from '../../../db/client'
import { localDate } from '../../../lib/dates'
import { buildCodingProject, projectNameParam } from '../../../insights/coding/project'
import { CodingRangeQuery, codingRange } from '../../../insights/coding/range'

/** One project's page. The name arrives URL-encoded (it may hold spaces or slashes) and is decoded once. */
export default defineEventHandler(async (event) => {
  const name = projectNameParam(getRouterParam(event, 'name') ?? '')
  if (!name) throw createError({ statusCode: 400, statusMessage: 'Bad project name' })
  const { range } = await getValidatedQuery(event, CodingRangeQuery.parse)
  const r = codingRange(range, localDate(new Date()))
  const project = await buildCodingProject(getDb(), name, r.from, r.to)
  if (!project) throw createError({ statusCode: 404, statusMessage: 'No such project in this range' })
  return project
})
