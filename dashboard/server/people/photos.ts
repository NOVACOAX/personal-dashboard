import { type SQL, sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { queryRows } from '../lib/sql'
import { hasPerson } from './profile'

/** A place key from the address bar; one that isn't valid percent-encoding is taken as typed (it then matches nothing). */
function decoded(s: string): string {
  try { return decodeURIComponent(s) } catch { return s }
}

export type PhotoFilter = { month?: string; year?: number; place?: string; offset: number; limit: number }

/**
 * The photos together (people redesign §2): asset ids of the person's Immich photo events, newest first, by month or
 * year (in `tz`) and place (`placeKey`: city|country, an empty country meaning none), with the filtered total.
 */
export async function personPhotos(db: Db, immichId: string | null, f: PhotoFilter, tz: string): Promise<{ ids: string[]; total: number }> {
  if (!immichId) return { ids: [], total: 0 }
  const where: SQL[] = [sql`source = 'immich'`, hasPerson(immichId)]
  if (f.month) where.push(sql`to_char(start_at at time zone ${tz}, 'YYYY-MM') = ${f.month}`)
  if (f.year) where.push(sql`extract(year from start_at at time zone ${tz})::int = ${f.year}`)
  if (f.place != null) {
    const raw = decoded(f.place)
    const cut = raw.lastIndexOf('|')
    const city = cut < 0 ? raw : raw.slice(0, cut)
    const country = cut < 0 ? '' : raw.slice(cut + 1)
    where.push(sql`coalesce(data->>'city', '') = ${city} and coalesce(data->>'country', '') = ${country}`)
  }
  const cond = sql.join(where, sql` and `)
  const [count] = await queryRows<{ n: number }>(db, sql`select count(*)::int as n from event where ${cond}`)
  const rows = await queryRows<{ id: string }>(db, sql`
    select data->>'assetId' as id from event where ${cond} order by start_at desc, id desc offset ${f.offset} limit ${f.limit}`)
  return { ids: rows.map(r => r.id), total: count?.n ?? 0 }
}
