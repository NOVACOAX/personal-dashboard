import { and, desc, eq } from 'drizzle-orm'
import type { Db } from '../db/client'
import { jobRun } from '../db/schema'
import { getSetting } from '../settings/store'
import { google } from '../sources/google/auth'
import { hasContactsScope } from '../sources/google/contacts'
import { sendDefaults } from './edit'

/** Settings › People (spec §10.3). `lastRun`: the newest contacts sync that actually ran (not skipped). */
export async function peopleSettings(db: Db) {
  const runs = await db.select({ at: jobRun.finishedAt, stats: jobRun.stats }).from(jobRun)
    .where(and(eq(jobRun.job, 'contacts-sync'), eq(jobRun.ok, true))).orderBy(desc(jobRun.startedAt)).limit(50)
  const real = runs.find(r => r.at && !(r.stats && 'skipped' in r.stats))
  return {
    sendDefaults: await sendDefaults(db),
    contacts: { connected: await google.status(db) === 'connected', permission: await hasContactsScope(db), lastRun: real?.at?.toISOString() ?? null },
    immich: { canRename: await getSetting<boolean>(db, 'immich.canRename') },
    me: await getSetting<number>(db, 'people.me') ?? null,
  }
}
