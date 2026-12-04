import { and, inArray, isNull, notInArray, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { contact } from '../../db/schema'
import { defineJob } from '../../jobs/runner'
import { reconcilePeople } from '../../people/reconcile'
import { getSetting, setSetting } from '../../settings/store'
import { google } from './auth'
import { type GContact, SyncTokenExpired, contactDisplayName, contactsClient, hasContactsScope } from './contacts'

const SYNC_TOKEN = 'contacts.syncToken'

/** Store contacts as Google sent them; one that was marked deleted and comes back is no longer deleted. */
export async function storeContacts(db: Db, contacts: GContact[]): Promise<void> {
  for (let i = 0; i < contacts.length; i += 500) {
    const rows = contacts.slice(i, i + 500).map(c => ({
      resourceName: c.resourceName, etag: c.etag, displayName: contactDisplayName(c), data: c as Record<string, unknown>, deletedAt: null,
    }))
    await db.insert(contact).values(rows).onConflictDoUpdate({
      target: contact.resourceName,
      set: { etag: sql`excluded.etag`, displayName: sql`excluded.display_name`, data: sql`excluded.data`, deletedAt: null, updatedAt: sql`now()` },
    })
  }
}

async function markDeleted(db: Db, resourceNames: string[], at: Date): Promise<number> {
  let n = 0
  for (let i = 0; i < resourceNames.length; i += 1000) {
    const rows = await db.update(contact).set({ deletedAt: at, updatedAt: at })
      .where(and(inArray(contact.resourceName, resourceNames.slice(i, i + 1000)), isNull(contact.deletedAt)))
      .returning({ r: contact.resourceName })
    n += rows.length
  }
  return n
}

/**
 * Google Contacts → the `contact` copy (spec §6.1). Incremental with the stored sync token; the first run, and any run
 * whose token Google no longer takes, lists everything and marks contacts that weren't listed as deleted. Skips
 * quietly while Google isn't connected or the sign-in doesn't include Contacts yet: the calendar is untouched.
 */
export const contactsSync = defineJob({
  name: 'contacts-sync',
  cron: '*/30 * * * *',
  runOnBoot: true,
  async run({ db, fetch, now }) {
    if (await google.status(db) !== 'connected') return { skipped: 'not-connected' }
    if (!await hasContactsScope(db)) return { skipped: 'no-contacts-permission' }
    const client = contactsClient(await google.getAccessToken(db, fetch, now), fetch)
    const stored = await getSetting<string>(db, SYNC_TOKEN)

    let full = !stored
    let res: Awaited<ReturnType<typeof client.list>>
    try {
      res = await client.list(stored ?? undefined)
    } catch (err) {
      if (!(err instanceof SyncTokenExpired) || !stored) throw err
      full = true
      res = await client.list()
    }

    const at = now()
    const gone = res.contacts.filter(c => c.metadata?.deleted)
    const live = res.contacts.filter(c => !c.metadata?.deleted)
    await storeContacts(db, live)
    let deleted = await markDeleted(db, gone.map(c => c.resourceName), at)
    // A full list names every contact there is: the others were deleted meanwhile. An empty answer is never taken
    // as "everything was deleted".
    if (full && live.length) {
      const missing = await db.select({ r: contact.resourceName }).from(contact)
        .where(and(isNull(contact.deletedAt), notInArray(contact.resourceName, live.map(c => c.resourceName))))
      deleted += await markDeleted(db, missing.map(m => m.r), at)
    }
    if (res.nextSyncToken) await setSetting(db, SYNC_TOKEN, res.nextSyncToken)
    return { changed: live.length, deleted, full, ...await reconcilePeople(db) }
  },
})
