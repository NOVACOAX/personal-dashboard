import type { Db } from '../db/client'
import { getSetting, setSetting } from '../settings/store'

/** Per-source connection settings (URL, API key, …) live under `source.<name>`. */
export const getSourceConfig = <T>(db: Db, source: string) => getSetting<T>(db, `source.${source}`)

/** `null` removes the configuration; jobs then skip with `not-configured`. */
export const setSourceConfig = (db: Db, source: string, value: object | null) => setSetting(db, `source.${source}`, value)

export const NOT_CONFIGURED = { skipped: 'not-configured' } as const

/**
 * New settings over old ones, keeping what the form didn't send (e.g. the chosen Jellyfin account
 * when only the key changes) — except when the address changed: an account chosen on the old
 * server means nothing on the new one.
 */
export function mergeSourceConfig(existing: Record<string, unknown>, incoming: Record<string, unknown>): Record<string, unknown> {
  const merged = { ...existing, ...incoming }
  if (existing.baseUrl && incoming.baseUrl && existing.baseUrl !== incoming.baseUrl && !('userId' in incoming)) delete merged.userId
  return merged
}
