import type { PgDatabase } from 'drizzle-orm/pg-core'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema'

// Both the postgres-js (production) and PGlite (tests) drizzle instances satisfy this.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Db = PgDatabase<any, typeof schema>

let db: Db | undefined

export function getDb(): Db {
  if (!db) {
    const url = process.env.DATABASE_URL
    if (!url) throw new Error('DATABASE_URL is not set')
    db = drizzle(postgres(url, { max: 10, onnotice: () => {} }), { schema }) as unknown as Db
  }
  return db
}

export const migrationsFolder = () => process.env.MIGRATIONS_DIR ?? './server/db/migrations'
