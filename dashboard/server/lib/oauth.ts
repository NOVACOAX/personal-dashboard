import { randomBytes } from 'node:crypto'
import type { Db } from '../db/client'
import { getSetting, setSetting } from '../settings/store'

/** The only redirect both Spotify and Google accept without a domain: a loopback on the Mac (scripts/oauth-loopback.ts). */
export const REDIRECT_URI = 'http://127.0.0.1:8888/callback'

export type OAuthClientConfig = { clientId: string; clientSecret: string }
export type OAuthToken = { refreshToken: string; accessToken: string; expiresAt: number; scope: string }
export type OAuthStatus = 'connected' | 'reconnect-needed' | 'not-configured'

export type OAuthProviderSpec = {
  /** Also the settings prefix: `<name>.client`, `<name>.token`, `<name>.status`, `<name>.oauthState`. */
  name: string
  authorizeUrl: string
  tokenUrl: string
  scopes: string
  /** Spotify wants HTTP Basic client auth; Google takes the credentials in the form body. */
  clientAuth: 'basic' | 'body'
  extraAuthorizeParams?: Record<string, string>
}

export class ReconnectNeeded extends Error {
  constructor(provider: string) {
    super(`${provider}:reconnect-needed`)
  }
}

export function oauthProvider(spec: OAuthProviderSpec) {
  const key = (k: string) => `${spec.name}.${k}`
  let inFlight: Promise<string> | null = null

  async function tokenRequest(db: Db, params: Record<string, string>, fetchFn: typeof fetch) {
    const client = await getSetting<OAuthClientConfig>(db, key('client'))
    if (!client) throw new Error(`${spec.name}:not-configured`)
    const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded' }
    const form = { ...params }
    if (spec.clientAuth === 'basic') {
      headers.Authorization = `Basic ${Buffer.from(`${client.clientId}:${client.clientSecret}`).toString('base64')}`
    } else {
      form.client_id = client.clientId
      form.client_secret = client.clientSecret
    }
    const res = await fetchFn(spec.tokenUrl, { method: 'POST', headers, body: new URLSearchParams(form).toString() })
    const body = await res.json().catch(() => ({})) as Record<string, unknown>
    return { ok: res.ok, status: res.status, body }
  }

  async function exchangeCode(db: Db, code: string, redirectUri: string, fetchFn: typeof fetch, now: () => Date = () => new Date()) {
    const r = await tokenRequest(db, { grant_type: 'authorization_code', code, redirect_uri: redirectUri }, fetchFn)
    if (!r.ok) throw new Error(`${spec.name}: code exchange failed (HTTP ${r.status} ${String(r.body.error_description ?? r.body.error ?? '')})`)
    // Providers normally return a refresh token here; if not, keep the one we have (or fail clearly).
    const previous = await getSetting<OAuthToken>(db, key('token'))
    const refreshToken = typeof r.body.refresh_token === 'string' ? r.body.refresh_token : previous?.refreshToken
    if (!refreshToken) throw new Error(`${spec.name}: the sign-in returned no refresh token; remove the app's access in your account and connect again`)
    const token: OAuthToken = {
      accessToken: String(r.body.access_token),
      refreshToken,
      expiresAt: now().getTime() + Number(r.body.expires_in) * 1000,
      scope: String(r.body.scope ?? ''),
    }
    await setSetting(db, key('token'), token)
    await setSetting(db, key('status'), 'connected' satisfies OAuthStatus)
  }

  async function accessTokenNow(db: Db, fetchFn: typeof fetch, now: () => Date): Promise<string> {
    const token = await getSetting<OAuthToken>(db, key('token'))
    const status = await getSetting<OAuthStatus>(db, key('status'))
    if (!token) throw new Error(`${spec.name}:not-connected`)
    if (status === 'reconnect-needed') throw new ReconnectNeeded(spec.name)
    if (token.expiresAt - 60_000 > now().getTime()) return token.accessToken

    const r = await tokenRequest(db, { grant_type: 'refresh_token', refresh_token: token.refreshToken }, fetchFn)
    if (!r.ok) {
      if (r.body.error === 'invalid_grant') {
        await setSetting(db, key('status'), 'reconnect-needed' satisfies OAuthStatus)
        throw new ReconnectNeeded(spec.name)
      }
      throw new Error(`${spec.name}: token refresh failed (HTTP ${r.status})`)
    }
    const next: OAuthToken = {
      accessToken: String(r.body.access_token),
      refreshToken: typeof r.body.refresh_token === 'string' ? r.body.refresh_token : token.refreshToken,
      expiresAt: now().getTime() + Number(r.body.expires_in) * 1000,
      scope: typeof r.body.scope === 'string' ? r.body.scope : token.scope,
    }
    await setSetting(db, key('token'), next)
    return next.accessToken
  }

  return {
    name: spec.name,
    exchangeCode,
    /** Single-flight: concurrent jobs share one refresh, so a rotated refresh token is never used twice. */
    getAccessToken(db: Db, fetchFn: typeof fetch, now: () => Date): Promise<string> {
      inFlight ??= accessTokenNow(db, fetchFn, now).finally(() => { inFlight = null })
      return inFlight
    },
    /** Start consent: a fresh `state` is stored and must come back with the code. */
    async authorizeUrl(db: Db): Promise<string> {
      const client = await getSetting<OAuthClientConfig>(db, key('client'))
      if (!client) throw new Error(`Save the ${spec.name} client ID and secret first`)
      const state = randomBytes(16).toString('hex')
      await setSetting(db, key('oauthState'), state)
      const url = new URL(spec.authorizeUrl)
      url.search = new URLSearchParams({
        client_id: client.clientId, response_type: 'code', redirect_uri: REDIRECT_URI, scope: spec.scopes, state,
        ...spec.extraAuthorizeParams,
      }).toString()
      return url.href
    },
    /** Finish consent: check `state` (single use), then exchange the code. */
    async finish(db: Db, code: string, state: string, fetchFn: typeof fetch, now: () => Date = () => new Date()) {
      const expected = await getSetting<string>(db, key('oauthState'))
      if (!expected || expected !== state) throw new Error('OAuth state mismatch; start again')
      await setSetting(db, key('oauthState'), null)
      await exchangeCode(db, code, REDIRECT_URI, fetchFn, now)
    },
    status: async (db: Db) => (await getSetting<OAuthStatus>(db, key('status'))) ?? 'not-configured',
  }
}

export type OAuthProvider = ReturnType<typeof oauthProvider>
