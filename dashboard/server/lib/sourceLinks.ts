import type { Db } from '../db/client'
import { getSourceConfig } from './sourceConfig'

export type SourceLinks = { jellyfin: string | null; immich: string | null; kavita: string | null; opengym: string | null }

/** openGym's usual address on the home network, when Settings gives none. */
export const OPENGYM_DEFAULT_URL = 'http://opengym.home'

const SOURCES = ['jellyfin', 'immich', 'kavita'] as const

/**
 * Where each media source lives, so pages can link into it ("continue in Jellyfin").
 * Only the address leaves here: the saved config also holds the API key, and nothing else is copied.
 */
export async function sourceLinks(db: Db): Promise<SourceLinks> {
  const entries = await Promise.all(SOURCES.map(async (name) => {
    const cfg = await getSourceConfig<{ baseUrl?: unknown }>(db, name)
    const base = typeof cfg?.baseUrl === 'string' ? cfg.baseUrl.trim().replace(/\/+$/, '') : ''
    return [name, base || null] as const
  }))
  const gym = await getSourceConfig<{ file?: unknown; webUrl?: unknown; disabled?: unknown }>(db, 'opengym')
  const web = typeof gym?.webUrl === 'string' ? gym.webUrl.trim().replace(/\/+$/, '') : ''
  const opengym = web || (typeof gym?.file === 'string' && gym.file && gym.disabled !== true ? OPENGYM_DEFAULT_URL : null)
  return { ...Object.fromEntries(entries), opengym } as SourceLinks
}
