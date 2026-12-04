import type { Db } from '../../db/client'
import { eq } from 'drizzle-orm'
import { event } from '../../db/schema'
import { deleteEvents, upsertEvents } from '../../events/store'
import { localDate } from '../../lib/dates'
import { NOT_CONFIGURED, getSourceConfig } from '../../lib/sourceConfig'
import { defineJob } from '../../jobs/runner'
import { getSetting, setSetting } from '../../settings/store'
import { putSnapshot } from '../../snapshots/store'
import { type ImmichConfig, immichClient } from './client'
import { assetToEvent } from './map'
import { reconcilePeople } from '../../people/reconcile'

const PAGE_SIZE = 250

/**
 * Sync position. We page through every asset updated after `updatedAfter` (new uploads, late uploads
 * of old photos, edits, face changes). When a pass finishes, `updatedAfter` moves to the newest seen.
 */
type SyncState = { updatedAfter: string | null; page: number; passStartedAt?: string | null }

/** Overlap between passes, so a change made just before a pass started is never missed. */
const PASS_OVERLAP_MS = 5 * 60_000

async function clientFor(db: Db, fetchFn: typeof fetch) {
  const cfg = await getSourceConfig<ImmichConfig>(db, 'immich')
  return cfg?.apiKey ? immichClient(cfg, fetchFn) : null
}

export function makeImmichPhotos({ maxPagesPerRun = 40 } = {}) {
  return defineJob({
    name: 'immich-photos',
    cron: '* * * * *',
    async run({ db, fetch, now }) {
      const client = await clientFor(db, fetch)
      if (!client) return NOT_CONFIGURED
      const state = (await getSetting<SyncState>(db, 'immich.sync')) ?? { updatedAfter: null, page: 1 }
      // Pages are offsets, so uploads or deletions during a long pass can shift items past us. The next
      // pass therefore starts from when this one began (not from the newest item seen), re-reading
      // anything changed meanwhile; the weekly sweep fills in anything still missed.
      if (state.page === 1 || !state.passStartedAt) state.passStartedAt = now().toISOString()
      let pages = 0
      let saved = 0
      let done = false
      while (pages < maxPagesPerRun) {
        const res = await client.search({ page: state.page, size: PAGE_SIZE, ...(state.updatedAfter ? { updatedAfter: state.updatedAfter } : {}) })
        pages++
        if (res.items.length) {
          await upsertEvents(db, res.items.map(assetToEvent))
          saved += res.items.length
        }
        if (!res.nextPage) {
          done = true
          state.updatedAfter = new Date(Date.parse(state.passStartedAt!) - PASS_OVERLAP_MS).toISOString()
          state.page = 1
          state.passStartedAt = null
          break
        }
        state.page = Number(res.nextPage)
      }
      await setSetting(db, 'immich.sync', state)
      return { pages, saved, done }
    },
  })
}

export const immichPhotos = makeImmichPhotos()

/**
 * Read Immich's people into today's `immich/people` snapshot. Also called right after a name is written to Immich,
 * so the new name shows on Today and Timeline at once (spec §7).
 */
export async function refreshImmichPeople(db: Db, fetchFn: typeof fetch, now: () => Date) {
  const client = await clientFor(db, fetchFn)
  if (!client) return NOT_CONFIGURED
  const people = (await client.people()).map(p => ({ id: p.id, name: p.name, birthDate: p.birthDate ?? null, isHidden: p.isHidden }))
  await putSnapshot(db, { source: 'immich', kind: 'people', takenOn: localDate(now()), data: people })
  return { people: people.length, named: people.filter(p => p.name).length }
}

export const immichPeople = defineJob({
  name: 'immich-people',
  cron: '15 3 * * *',
  runOnBoot: true,
  async run({ db, fetch, now }) {
    const stats = await refreshImmichPeople(db, fetch, now)
    if ('skipped' in stats) return stats
    return { ...stats, ...await reconcilePeople(db) }
  },
})

/**
 * Once a week, list every asset id Immich still has and drop photos deleted there.
 * Only after a complete sweep, and never when Immich reports nothing at all (a wrong key or an
 * empty answer must not wipe the timeline).
 */
export const immichPrune = defineJob({
  name: 'immich-prune',
  cron: '30 5 * * 0',
  async run({ db, fetch }) {
    const client = await clientFor(db, fetch)
    if (!client) return NOT_CONFIGURED
    const present = new Set<string>()
    for (let page = 1; ; page++) {
      const res = await client.idsPage(page)
      res.ids.forEach(id => present.add(id))
      if (!res.nextPage) break
    }
    if (!present.size) return { skipped: 'empty-sweep' }
    const stored = await db.select({ externalId: event.externalId }).from(event).where(eq(event.source, 'immich'))
    const storedIds = new Set(stored.map(s => s.externalId))
    const gone = [...storedIds].filter(id => !present.has(id))
    let removed = 0
    for (let i = 0; i < gone.length; i += 1000) removed += await deleteEvents(db, 'immich', gone.slice(i, i + 1000))
    // Photos Immich has that the sync missed (e.g. shifted past during a long first walk).
    let added = 0
    for (const id of [...present].filter(id => !storedIds.has(id)).slice(0, 500)) {
      await upsertEvents(db, [assetToEvent(await client.asset(id))])
      added++
    }
    return { seen: present.size, removed, added }
  },
})

/** Faces are recognised after upload; once a week re-read everything updated in the last 30 days. */
export const immichResync = defineJob({
  name: 'immich-resync',
  cron: '0 5 * * 0',
  async run({ db, fetch, now }) {
    const client = await clientFor(db, fetch)
    if (!client) return NOT_CONFIGURED
    const since = new Date(now().getTime() - 30 * 86_400_000).toISOString()
    let saved = 0
    for (let page = 1; ; page++) {
      const res = await client.search({ page, size: PAGE_SIZE, updatedAfter: since })
      await upsertEvents(db, res.items.map(assetToEvent))
      saved += res.items.length
      if (!res.nextPage) break
    }
    return { saved }
  },
})
