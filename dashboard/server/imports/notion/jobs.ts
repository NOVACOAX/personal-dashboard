import { defineJob } from '../../jobs/runner'
import { importNotionBooks } from './importer'
import { readSnapshot } from './snapshot'

/**
 * The Notion Book Tracker, imported from the snapshot the build session left in `/data/imports/notion/`.
 * Idempotent, so it may run again; run by hand only (never scheduled: `manual`).
 */
export const notionBooks = defineJob({
  name: 'notion-books',
  cron: '0 4 1 1 *',
  manual: true,
  async run({ db, fetch }) {
    const snap = await readSnapshot(process.env.IMPORT_DIR ?? '/data/imports')
    if (!snap) return { skipped: 'no-snapshot' }
    return importNotionBooks(db, snap, fetch)
  },
})
