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

const PAGE_SIZE = 250

/**
 * Sync position. We page through every asset updated after `updatedAfter` (new uploads, late uploads
 * of old photos, edits, face changes). When a pass finishes, `updatedAfter` moves to the newest seen.
 */
type SyncState = { updatedAfter: string | null; page: number; maxUpdated: string | null }

async function clientFor(db: Db, fetchFn: typeof fetch) {
  const cfg = await getSourceConfig<ImmichConfig>(db, 'immich')
  return cfg?.apiKey ? immichClient(cfg, fetchFn) : null
}

export function makeImmichPhotos({ maxPagesPerRun = 40 } = {}) {
  return defineJob({
    name: 'immich-photos',
    cron: '*/20 * * * *',
    async run({ db, fetch }) {
      const client = await clientFor(db, fetch)
      if (!client) return NOT_CONFIGURED
      const state = (await getSetting<SyncState>(db, 'immich.sync')) ?? { updatedAfter: null, page: 1, maxUpdated: null }
      let pages = 0
      let saved = 0
      let done = false
      while (pages < maxPagesPerRun) {
        const res = await client.search({ page: state.page, size: PAGE_SIZE, ...(state.updatedAfter ? { updatedAfter: state.updatedAfter } : {}) })
        pages++
        if (res.items.length) {
          await upsertEvents(db, res.items.map(assetToEvent))
          saved += res.items.length
          const newest = res.items.reduce((m, a) => (a.updatedAt > m ? a.updatedAt : m), state.maxUpdated ?? '')
          state.maxUpdated = newest || state.maxUpdated
        }
        if (!res.nextPage) {
          done = true
          state.updatedAfter = state.maxUpdated ?? state.updatedAfter
          state.page = 1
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

export const immichPeople = defineJob({
  name: 'immich-people',
  cron: '15 3 * * *',
  runOnBoot: true,
  async run({ db, fetch, now }) {
    const client = await clientFor(db, fetch)
    if (!client) return NOT_CONFIGURED
    const people = (await client.people()).map(p => ({ id: p.id, name: p.name, birthDate: p.birthDate ?? null, isHidden: p.isHidden }))
    await putSnapshot(db, { source: 'immich', kind: 'people', takenOn: localDate(now()), data: people })
    return { people: people.length, named: people.filter(p => p.name).length }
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
    const gone = stored.map(s => s.externalId).filter(id => !present.has(id))
    let removed = 0
    for (let i = 0; i < gone.length; i += 1000) removed += await deleteEvents(db, 'immich', gone.slice(i, i + 1000))
    return { seen: present.size, removed }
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
