import { sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { getSetting } from '../../settings/store'
import { normId } from './map'

/** Item ids of Jellyfin libraries left out of Watching (spec "Trailers"), written daily by `jellyfin-libraries`. */
export type ExcludedItems = { libraries: string[]; ids: string[]; at: string }
export const EXCLUDED_KEY = 'jellyfin.excludedItemIds'
export const EXCLUDED_LIBRARIES = ['trailers']

const TTL_MS = 5 * 60_000
// Per database handle (one in production; tests make many).
const cache = new Map<Db, { at: number; ids: Set<string> }>()

/** The ids (lower case, no dashes), read at most every 5 minutes per process. */
export async function excludedItemIds(db: Db): Promise<Set<string>> {
  const hit = cache.get(db)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.ids
  const s = await getSetting<ExcludedItems>(db, EXCLUDED_KEY)
  const ids = new Set((Array.isArray(s?.ids) ? s.ids : []).map(normId))
  cache.set(db, { at: Date.now(), ids })
  return ids
}

/** After the job writes a new list, or between tests. */
export function forgetExcluded(db?: Db) {
  if (db) cache.delete(db)
  else cache.clear()
}

/** Whether an item id (any case, with or without dashes) is left out. */
export const isExcluded = (ids: Set<string>, itemId: unknown) => typeof itemId === 'string' && ids.has(normId(itemId))

/** An SQL condition over event `e`: its Jellyfin item is not left out. */
export function notExcludedSql(ids: Iterable<string>) {
  const list = [...ids]
  if (!list.length) return sql`true`
  return sql`replace(lower(coalesce(e.data->>'itemId', '')), '-', '') not in (${sql.join(list.map(i => sql`${i}`), sql`, `)})`
}
