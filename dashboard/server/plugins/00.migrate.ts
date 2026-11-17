import { migrate } from 'drizzle-orm/postgres-js/migrator'
import { getDb, migrationsFolder } from '../db/client'

export default defineNitroPlugin(async () => {
  if (!process.env.DATABASE_URL) {
    console.warn('[migrate] DATABASE_URL not set; skipping migrations')
    return
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: migrationsFolder() })
  console.info('[migrate] database is up to date')
})
