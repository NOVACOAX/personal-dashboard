import { getDb } from '../../db/client'
import { getTvSettings, saveTvAddress, TvAddressBody } from '../../settings/tv'

/** Body { address: 'host:port' }. */
export default defineEventHandler(async (event) => {
  const { address } = await readValidatedBody(event, TvAddressBody.parse)
  const db = getDb()
  await saveTvAddress(db, address)
  return getTvSettings(db)
})
