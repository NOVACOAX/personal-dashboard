import { getDb } from '../../../db/client'
import { IdParam } from '../../../books/params'
import { listNotes } from '../../../books/store'

export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, IdParam.parse)
  return listNotes(getDb(), id)
})
