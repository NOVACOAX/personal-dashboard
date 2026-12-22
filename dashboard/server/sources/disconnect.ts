import { getDb } from '../db/client'
import type { OAuthStatus } from '../lib/oauth'
import { setSourceConfig } from '../lib/sourceConfig'
import { setSetting } from '../settings/store'

/**
 * Settings' Disconnect: forget what connects the dashboard to a source; its jobs then skip as not connected.
 * OAuth sources keep their app (client id and secret), so reconnecting needs only the sign-in.
 * Shared because a source with its own route folder or file hides `[provider].delete.ts` for that name.
 */
const DISCONNECT: Record<string, (db: ReturnType<typeof getDb>) => Promise<void>> = {
  jellyfin: db => setSourceConfig(db, 'jellyfin', null),
  immich: db => setSourceConfig(db, 'immich', null),
  kavita: db => setSourceConfig(db, 'kavita', null),
  chirp: db => setSourceConfig(db, 'chirp', null),
  // openGym is read from disk and needs no key, so "disconnected" is remembered (its job skips as disconnected).
  opengym: db => setSourceConfig(db, 'opengym', { disabled: true }),
  wakatime: db => setSetting(db, 'wakatime.apiKey', null),
  youtube: db => setSetting(db, 'youtube.apiKey', null),
  spotify: db => signOut(db, 'spotify'),
  google: db => signOut(db, 'google'),
}

async function signOut(db: ReturnType<typeof getDb>, name: string) {
  await setSetting(db, `${name}.token`, null)
  await setSetting(db, `${name}.status`, 'not-configured' satisfies OAuthStatus)
}

export async function disconnectSource(name: string): Promise<{ ok: true }> {
  const fn = Object.hasOwn(DISCONNECT, name) ? DISCONNECT[name] : undefined
  if (!fn) throw createError({ statusCode: 404, statusMessage: `Unknown source: ${name}` })
  await fn(getDb())
  return { ok: true }
}
