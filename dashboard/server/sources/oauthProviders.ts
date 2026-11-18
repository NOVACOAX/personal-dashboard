import type { OAuthProvider } from '../lib/oauth'
import { google } from './google/auth'
import { spotify } from './spotify/auth'

/** Providers that connect through scripts/oauth-loopback.ts on the Mac. */
export const OAUTH_PROVIDERS: Record<string, OAuthProvider> = { spotify, google }

export function providerOr404(name: string | undefined): OAuthProvider {
  const p = name ? OAUTH_PROVIDERS[name] : undefined
  if (!p) throw createError({ statusCode: 404, statusMessage: `Unknown sign-in provider: ${name}` })
  return p
}
