import { getDb } from '../../../db/client'
import { IdParam } from '../../../books/params'
import { listHighlights } from '../../../books/store'

export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, IdParam.parse)
  return listHighlights(getDb(), id)
})
