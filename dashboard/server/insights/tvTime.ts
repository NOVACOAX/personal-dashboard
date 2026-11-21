import { sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { localDate, startOfLocalDay } from '../lib/dates'
import { queryRows } from '../lib/sql'

/** Start of the first local day with TV apps over ADB, or null when there are none yet. */
export async function tvAppsFrom(db: Db): Promise<Date | null> {
  const [row] = await queryRows<{ at: Date | string | null }>(db, sql`
    select min(start_at) as at from event where source = 'screentime' and kind = 'app' and data->>'platform' = 'androidtv'`)
  return row?.at ? startOfLocalDay(localDate(new Date(row.at))) : null
}
