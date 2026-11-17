import type { Db } from '../../db/client'
import { getSetting, setSetting } from '../../settings/store'

export const SPOTIFY_SCOPES = 'user-read-currently-playing user-read-playback-state user-read-recently-played user-top-read user-library-read playlist-read-private playlist-read-collaborative user-follow-read user-read-private'
export const SPOTIFY_REDIRECT_URI = 'http://127.0.0.1:8888/callback'
const TOKEN_URL = 'https://accounts.spotify.com/api/token'

export type SpotifyClientConfig = { clientId: string; clientSecret: string }
export type SpotifyToken = { refreshToken: string; accessToken: string; expiresAt: number; scope: string }
export type SpotifyStatus = 'connected' | 'reconnect-needed' | 'not-configured'

export class SpotifyReconnectNeeded extends Error {
  constructor() {
    super('spotify:reconnect-needed')
  }
}

async function tokenRequest(db: Db, params: Record<string, string>, fetchFn: typeof fetch) {
  const client = await getSetting<SpotifyClientConfig>(db, 'spotify.client')
  if (!client) throw new Error('spotify:not-configured')
  const res = await fetchFn(TOKEN_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${Buffer.from(`${client.clientId}:${client.clientSecret}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(params).toString(),
  })
  const body = await res.json().catch(() => ({})) as Record<string, unknown>
  return { ok: res.ok, status: res.status, body }
}

export async function exchangeCode(db: Db, code: string, redirectUri: string, fetchFn: typeof fetch, now: () => Date = () => new Date()): Promise<void> {
  const r = await tokenRequest(db, { grant_type: 'authorization_code', code, redirect_uri: redirectUri }, fetchFn)
  if (!r.ok) throw new Error(`spotify: code exchange failed (HTTP ${r.status} ${String(r.body.error ?? '')})`)
  const token: SpotifyToken = {
    accessToken: String(r.body.access_token),
    refreshToken: String(r.body.refresh_token),
    expiresAt: now().getTime() + Number(r.body.expires_in) * 1000,
    scope: String(r.body.scope ?? ''),
  }
  await setSetting(db, 'spotify.token', token)
  await setSetting(db, 'spotify.status', 'connected' satisfies SpotifyStatus)
}

let inFlight: Promise<string> | null = null

/** Single-flight: concurrent jobs share one refresh, so a rotated refresh token is never used twice. */
export function getAccessToken(db: Db, fetchFn: typeof fetch, now: () => Date): Promise<string> {
  inFlight ??= accessTokenNow(db, fetchFn, now).finally(() => { inFlight = null })
  return inFlight
}

async function accessTokenNow(db: Db, fetchFn: typeof fetch, now: () => Date): Promise<string> {
  const token = await getSetting<SpotifyToken>(db, 'spotify.token')
  const status = await getSetting<SpotifyStatus>(db, 'spotify.status')
  if (!token) throw new Error('spotify:not-connected')
  if (status === 'reconnect-needed') throw new SpotifyReconnectNeeded()
  if (token.expiresAt - 60_000 > now().getTime()) return token.accessToken

  const r = await tokenRequest(db, { grant_type: 'refresh_token', refresh_token: token.refreshToken }, fetchFn)
  if (!r.ok) {
    if (r.body.error === 'invalid_grant') {
      await setSetting(db, 'spotify.status', 'reconnect-needed' satisfies SpotifyStatus)
      throw new SpotifyReconnectNeeded()
    }
    throw new Error(`spotify: token refresh failed (HTTP ${r.status})`)
  }
  const next: SpotifyToken = {
    accessToken: String(r.body.access_token),
    refreshToken: typeof r.body.refresh_token === 'string' ? r.body.refresh_token : token.refreshToken,
    expiresAt: now().getTime() + Number(r.body.expires_in) * 1000,
    scope: typeof r.body.scope === 'string' ? r.body.scope : token.scope,
  }
  await setSetting(db, 'spotify.token', next)
  return next.accessToken
}
