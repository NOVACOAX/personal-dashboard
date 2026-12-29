import { getDb } from '../../db/client'
import { getSourceConfig } from '../../lib/sourceConfig'
import type { OAuthClientConfig } from '../../lib/oauth'
import { getSetting } from '../../settings/store'
import { appExpiry, getAppDevices } from '../../settings/appDevices'
import { listStateFiles } from '../../sources/opengym/read'

/** Connection state for the Settings page. Never includes API keys, secrets or tokens. */
export default defineEventHandler(async () => {
  const db = getDb()
  const oauth = async (name: string) => {
    const client = await getSetting<OAuthClientConfig>(db, `${name}.client`)
    return { clientConfigured: Boolean(client), clientId: client?.clientId ?? null, status: (await getSetting<string>(db, `${name}.status`)) ?? 'not-configured' }
  }
  const pull = async (name: string) => {
    const cfg = await getSourceConfig<{ baseUrl?: string; userId?: string; file?: string }>(db, name)
    return { configured: Boolean(cfg), baseUrl: cfg?.baseUrl ?? null, userId: cfg?.userId ?? null, file: cfg?.file ?? null }
  }
  return {
    wakatime: {
      configured: Boolean(await getSetting(db, 'wakatime.apiKey')),
      backfill: { done: Boolean(await getSetting(db, 'wakatime.backfill.done')), oldest: await getSetting<string>(db, 'wakatime.backfill.oldest') },
    },
    spotify: { ...(await oauth('spotify')), lastLiveAt: await getSetting<string>(db, 'spotify.lastLiveAt') },
    google: await oauth('google'),
    jellyfin: { ...(await pull('jellyfin')), reportingSince: await getSetting<string>(db, 'jellyfin.reportingSince') },
    immich: await pull('immich'),
    kavita: await pull('kavita'),
    chirp: await pull('chirp'),
    opengym: await (async () => {
      const cfg = await getSourceConfig<{ webUrl?: string; disabled?: boolean }>(db, 'opengym')
      return { ...(await pull('opengym')), files: await listStateFiles(), webUrl: cfg?.webUrl ?? null, disabled: Boolean(cfg?.disabled) }
    })(),
    youtube: {
      keySet: Boolean(await getSetting(db, 'youtube.apiKey')),
      import: (await getSetting<{ state: string; finishedAt?: string }>(db, 'youtube.import')) ?? { state: 'none' },
    },
    screentime: {
      lastIngestAt: await getSetting<string>(db, 'screentime.lastIngestAt'),
      devices: (await getSetting<{ id: string; name: string; platform: string }[]>(db, 'screentime.devices')) ?? [],
    },
    // Hearth on the phones (the installs that send health), the iPhone first, with when its signature runs out.
    apps: Object.entries(await getAppDevices(db)).filter(([, d]) => d.lastHealthAt)
      .map(([id, d]) => ({ id, name: d.name, platform: d.platform, lastHealthAt: d.lastHealthAt ?? null, lastScreentimeAt: d.lastScreentimeAt ?? null, expiry: appExpiry(d.appExpiresAt) }))
      .sort((a, b) => (a.platform === 'ios' ? 0 : 1) - (b.platform === 'ios' ? 0 : 1) || a.name.localeCompare(b.name)),
  }
})
