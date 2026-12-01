import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import type { Db } from '../../server/db/client'
import * as schema from '../../server/db/schema'

export async function createTestDb(): Promise<Db> {
  const db = drizzle(new PGlite(), { schema })
  await migrate(db, { migrationsFolder: './server/db/migrations' })
  return db as unknown as Db
}

/**
 * A test database migrated only up to migration `lastIdx` (from the journal), and a function that applies the rest.
 * For data migrations: seed the old shape, then migrate on.
 */
export async function createTestDbUpTo(lastIdx: number): Promise<{ db: Db, migrateRest: () => Promise<void> }> {
  const { cpSync, mkdtempSync, readFileSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'migrations-'))
  cpSync('./server/db/migrations', dir, { recursive: true })
  const journalPath = join(dir, 'meta/_journal.json')
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { idx: number }[] }
  journal.entries = journal.entries.filter(e => e.idx <= lastIdx)
  writeFileSync(journalPath, JSON.stringify(journal))
  const db = drizzle(new PGlite(), { schema })
  await migrate(db, { migrationsFolder: dir })
  return { db: db as unknown as Db, migrateRest: () => migrate(db, { migrationsFolder: './server/db/migrations' }) }
}
