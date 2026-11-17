import { randomBytes } from 'node:crypto'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import type { Db } from '../../server/db/client'
import * as schema from '../../server/db/schema'

/** A throwaway database on a real Postgres (TEST_DATABASE_URL), to catch driver differences PGlite hides. */
export async function createPostgresDb(): Promise<{ db: Db; drop: () => Promise<void> }> {
  const admin = postgres(process.env.TEST_DATABASE_URL!, { max: 1, onnotice: () => {} })
  const name = `pd_test_${randomBytes(4).toString('hex')}`
  await admin.unsafe(`create database ${name}`)
  const url = new URL(process.env.TEST_DATABASE_URL!)
  url.pathname = `/${name}`
  const client = postgres(url.href, { max: 2, onnotice: () => {} })
  const db = drizzle(client, { schema })
  await migrate(db, { migrationsFolder: './server/db/migrations' })
  return {
    db: db as unknown as Db,
    drop: async () => {
      await client.end()
      await admin.unsafe(`drop database ${name}`)
      await admin.end()
    },
  }
}
