import type { Db } from '../db/client'
import { getSetting, setSetting } from '../settings/store'

/** Per-source connection settings (URL, API key, …) live under `source.<name>`. */
export const getSourceConfig = <T>(db: Db, source: string) => getSetting<T>(db, `source.${source}`)

/** `null` removes the configuration; jobs then skip with `not-configured`. */
export const setSourceConfig = (db: Db, source: string, value: object | null) => setSetting(db, `source.${source}`, value)

export const NOT_CONFIGURED = { skipped: 'not-configured' } as const
